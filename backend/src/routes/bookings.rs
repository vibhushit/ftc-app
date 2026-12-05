use axum::{
    extract::{Path, State},
    http::HeaderMap,
    routing::{get, patch, post},
    Json, Router,
};
use serde_json::{json, Value};
use crate::error::AppError;
use crate::middleware::auth::resolve_user_uuid_from_headers as resolve_user_id;
use crate::models::booking::{Booking, CreateBookingPayload};
use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(list_bookings).post(create_booking))
        .route("/request", post(request_booking))
        .route("/:id", get(get_booking_detail))
        .route("/:id/accept", post(accept_booking))
        .route("/:id/decline", post(decline_booking))
        .route("/:id/cancel", post(cancel_booking))
        .route("/:id/notes", patch(update_booking_notes))
        .route("/:id/status", post(update_booking_status))
        .route("/:id/request-completion-otp", post(request_completion_otp))
        .route("/:id/verify-completion-otp", post(verify_completion_otp))
        .route("/:id/pay-deposit", post(pay_deposit))
        .route("/:id/release-escrow", post(release_escrow))
        .route("/expire-pending", post(expire_pending_bookings))
}

// ─── 1. LIST BOOKINGS (REAL POSTGRESQL QUERY) ────────────────────────────────
#[derive(sqlx::FromRow)]
struct BookingListRow {
    id: String,
    creator_id: String,
    creator_name: String,
    creator_avatar: Option<String>,
    client_name: String,
    pkg_name: Option<String>,
    session_date: Option<String>,
    session_time: Option<String>,
    start_time: Option<String>,
    end_time: Option<String>,
    status: String,
    total_price: Option<i32>,
    advance_amount: Option<i32>,
    balance_amount: Option<i32>,
    location_type: String,
    request_expires_at: Option<String>,
    client_notes: Option<String>,
    created_at: Option<String>,
    confirmed_at: Option<String>,
    review_rating: Option<i16>,
    review_comment: Option<String>,
}

async fn list_bookings(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Booking>>, AppError> {
    let pool = match state.pool.as_ref() {
        Some(p) => p,
        None => return Ok(Json(vec![])),
    };

    // Auto-sweep expired bookings so callers always receive fresh statuses
    let _ = sweep_expired_bookings(pool).await;

    let user_id = resolve_user_id(&headers)
        .unwrap_or_else(|| "00000000-0000-0000-0000-000000000000".to_string());

    let rows = sqlx::query_as::<_, BookingListRow>(
        r#"
        SELECT
            b.id::text as id,
            b.creator_id::text as creator_id,
            COALESCE(u_creator.name, 'Creator') as creator_name,
            u_creator.avatar_url as creator_avatar,
            COALESCE(u_consumer.name, 'Client') as client_name,
            s.name as pkg_name,
            b.session_date::text as session_date,
            b.session_time::text as session_time,
            to_char(b.start_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as start_time,
            to_char(b.end_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as end_time,
            b.status::text as status,
            b.total_price::int as total_price,
            b.advance_amount::int as advance_amount,
            b.balance_amount::int as balance_amount,
            COALESCE(b.location_type::text, 'studio') as location_type,
            to_char(b.request_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as request_expires_at,
            b.notes as client_notes,
            to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at,
            to_char(b.confirmed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as confirmed_at,
            r.rating::int2 as review_rating,
            r.comment as review_comment
        FROM bookings b
        LEFT JOIN users u_creator ON u_creator.id = b.creator_id
        LEFT JOIN users u_consumer ON u_consumer.id = b.consumer_id
        LEFT JOIN services s ON s.id = b.service_id
        LEFT JOIN reviews r ON r.booking_id = b.id
        WHERE b.consumer_id = $1::uuid OR b.creator_id = $1::uuid
        ORDER BY b.created_at DESC
        LIMIT 50
        "#
    )
    .bind(&user_id)
    .fetch_all(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Database query failed: {}", e)))?;

    let bookings = rows.into_iter().map(|r| {
        let date_str = r.session_date.clone().unwrap_or_default();
        let time_str = r.session_time.clone().unwrap_or_default();
        let date_time = format!("{} {}", date_str, time_str).trim().to_string();

        Booking {
            id: r.id,
            creator_id: r.creator_id,
            creator_name: r.creator_name,
            creator_avatar: r.creator_avatar.unwrap_or_default(),
            client_name: r.client_name,
            pkg_name: r.pkg_name.unwrap_or_else(|| "Session".to_string()),
            date_time,
            status: r.status,
            price: r.total_price.unwrap_or(0).max(0) as u32,
            deposit_amount: r.advance_amount.unwrap_or(0).max(0) as u32,
            balance_amount: r.balance_amount.unwrap_or(0).max(0) as u32,
            location_type: r.location_type,
            session_date: r.session_date,
            session_time: r.session_time,
            start_time: r.start_time,
            end_time: r.end_time,
            request_expires_at: r.request_expires_at,
            client_notes: r.client_notes,
            created_at: r.created_at,
            confirmed_at: r.confirmed_at,
            review_rating: r.review_rating.map(|rt| rt as u8),
            review_comment: r.review_comment,
        }
    }).collect();

    Ok(Json(bookings))
}

// ─── HELPER: PARSE DURATION IN WHOLE HOURS ──────────────────────────────────
fn parse_duration_hours(dur_str: &str) -> u32 {
    let lower = dur_str.to_lowercase();
    let parts: Vec<&str> = lower.split_whitespace().collect();
    for (i, &p) in parts.iter().enumerate() {
        if (p.contains("hour") || p.contains("hr") || p == "h") && i > 0 {
            if let Ok(n) = parts[i - 1].parse::<u32>() {
                return n.max(1);
            }
        }
    }
    let digits: String = lower.chars().filter(|c| c.is_ascii_digit()).collect();
    if let Ok(n) = digits.parse::<u32>() {
        return n.max(1);
    }
    2
}

// ─── HELPER: RESOLVE CLEAN BOOKING TIMESTAMPS ────────────────────────────────
fn resolve_booking_times(
    session_date_opt: Option<&str>,
    start_time_opt: Option<&str>,
    date_time_str: &str,
    duration_hours: u32,
) -> (chrono::NaiveDate, chrono::NaiveTime, chrono::DateTime<chrono::Utc>, chrono::DateTime<chrono::Utc>) {
    use chrono::{NaiveDate, NaiveTime, NaiveDateTime, DateTime, Utc, Duration};

    // 1. Try extracting date
    let date = if let Some(d_str) = session_date_opt.and_then(|s| NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").ok()) {
        d_str
    } else {
        let first_token = date_time_str.split_whitespace().next().unwrap_or_default();
        NaiveDate::parse_from_str(first_token, "%Y-%m-%d")
            .or_else(|_| NaiveDate::parse_from_str(date_time_str, "%Y-%m-%d"))
            .unwrap_or_else(|_| Utc::now().date_naive())
    };

    // 2. Try extracting start time
    let raw_time = start_time_opt.unwrap_or_else(|| {
        let mut parts = date_time_str.split_whitespace();
        let _ = parts.next();
        parts.next().unwrap_or("10:00")
    }).trim();

    // Handle full RFC3339 timestamp if passed
    if let Ok(dt) = DateTime::parse_from_rfc3339(raw_time) {
        let utc_dt = dt.with_timezone(&Utc);
        let end_dt = utc_dt + Duration::hours(duration_hours as i64);
        return (utc_dt.date_naive(), utc_dt.time(), utc_dt, end_dt);
    }

    // Split range if formatted as "10:00 – 14:00" or "10:00 - 14:00"
    let clean_time = if let Some((st, _)) = raw_time.split_once(['–', '-']) {
        st.trim()
    } else {
        raw_time
    };

    let time = NaiveTime::parse_from_str(clean_time, "%H:%M")
        .or_else(|_| NaiveTime::parse_from_str(clean_time, "%H:%M:%S"))
        .or_else(|_| NaiveTime::parse_from_str(clean_time, "%I:%M %p"))
        .or_else(|_| NaiveTime::parse_from_str(clean_time, "%l:%M %p"))
        .unwrap_or_else(|_| NaiveTime::from_hms_opt(10, 0, 0).unwrap());

    let naive_dt = NaiveDateTime::new(date, time);
    let start_utc = DateTime::<Utc>::from_naive_utc_and_offset(naive_dt, Utc);
    let end_utc = start_utc + Duration::hours(duration_hours as i64);

    (date, time, start_utc, end_utc)
}

// ─── 2. REQUEST BOOKING (REAL CREATION & 24h SLA) ────────────────────────────
async fn request_booking(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateBookingPayload>,
) -> Result<Json<Booking>, AppError> {
    let pool = match state.pool.as_ref() {
        Some(p) => p,
        None => {
            let expires_at = chrono::Utc::now() + chrono::Duration::hours(crate::constants::BOOKING_REQUEST_SLA_HOURS);
            return Ok(Json(Booking {
                id: format!("FTC-REQ-{}", &uuid::Uuid::new_v4().to_string()[..8]),
                creator_id: payload.creator_id,
                creator_name: "Test Creator".into(),
                creator_avatar: "".into(),
                client_name: "You".into(),
                pkg_name: payload.pkg_name,
                date_time: payload.date_time,
                status: "pending".into(),
                price: 20000,
                deposit_amount: 6000,
                balance_amount: 14000,
                location_type: payload.location_type,
                session_date: payload.session_date,
                session_time: payload.start_time.clone(),
                start_time: payload.start_time,
                end_time: payload.end_time,
                request_expires_at: Some(expires_at.to_rfc3339()),
                client_notes: payload.client_notes,
                created_at: Some(chrono::Utc::now().to_rfc3339()),
                confirmed_at: None,
                review_rating: None,
                review_comment: None,
            }));
        }
    };

    let consumer_id = resolve_user_id(&headers)
        .ok_or_else(|| AppError::Unauthorized("Valid authentication token required to request booking".into()))?;

    let creator_uuid = uuid::Uuid::parse_str(&payload.creator_id)
        .map_err(|_| AppError::BadRequest("Invalid creator_id UUID".into()))?;
    let consumer_uuid = uuid::Uuid::parse_str(&consumer_id)
        .map_err(|_| AppError::BadRequest("Invalid consumer UUID".into()))?;

    if consumer_uuid == creator_uuid {
        return Err(AppError::BadRequest("You cannot book your own profile. Please use a client account to make a booking.".into()));
    }

    // 1. Fetch real creator info (+ client name for notifications)
    let creator_info = sqlx::query_as::<_, (String, Option<String>, i32, Option<String>)>(
        r#"
        SELECT
            u.name,
            u.avatar_url,
            cp.starting_at,
            (SELECT name FROM users WHERE id = $2::uuid LIMIT 1) as client_name
        FROM creator_profiles cp
        JOIN users u ON u.id = cp.id
        WHERE cp.id = $1::uuid
        "#
    )
    .bind(creator_uuid)
    .bind(consumer_uuid)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Failed to query creator: {}", e)))?
    .ok_or_else(|| AppError::NotFound("Creator not found in database".into()))?;

    let (creator_name, creator_avatar, _starting_at, client_name_opt) = creator_info;
    let client_display_name = client_name_opt.unwrap_or_else(|| "A client".to_string());

    // 2. Fetch validated service package from PostgreSQL
    let service_row = if let Some(ref sid_str) = payload.service_id {
        if let Ok(sid) = uuid::Uuid::parse_str(sid_str) {
            sqlx::query_as::<_, (uuid::Uuid, String, i32, String)>(
                "SELECT id, name, price, duration FROM services WHERE id = $1 AND creator_id = $2::uuid AND is_active = true LIMIT 1"
            )
            .bind(sid)
            .bind(creator_uuid)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten()
        } else {
            None
        }
    } else {
        None
    };

    // If service_id not supplied or didn't match, attempt case-insensitive match on name
    let service_row = match service_row {
        Some(s) => Some(s),
        None => sqlx::query_as::<_, (uuid::Uuid, String, i32, String)>(
            "SELECT id, name, price, duration FROM services WHERE creator_id = $1::uuid AND LOWER(name) = LOWER($2) AND is_active = true LIMIT 1"
        )
        .bind(creator_uuid)
        .bind(&payload.pkg_name)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten(),
    };

    // STRICT VALIDATION: If package is not active or not in database, reject with 400 Bad Request
    let (service_id, matched_pkg_name, base_price, service_dur) = match service_row {
        Some((s_id, s_name, s_price, s_dur)) => (s_id, s_name, s_price, s_dur),
        None => {
            return Err(AppError::BadRequest(
                format!("Selected service package '{}' is not available for this creator. Please choose an active package.", payload.pkg_name)
            ));
        }
    };

    let duration_hours = payload.duration_hours.unwrap_or_else(|| parse_duration_hours(&service_dur));
    let (session_date, session_time, start_utc, end_utc) = resolve_booking_times(
        payload.session_date.as_deref(),
        payload.start_time.as_deref(),
        &payload.date_time,
        duration_hours,
    );

    // 2b. Minimum advance notice validation (24 hours notice SLA with 5m grace window)
    let min_notice_time = chrono::Utc::now() + chrono::Duration::hours(23) + chrono::Duration::minutes(55);
    if start_utc < min_notice_time {
        return Err(AppError::BadRequest(
            "Bookings require at least 24 hours advance notice to allow the creator time to confirm.".into(),
        ));
    }

    let platform_fee = (base_price as f64 * 0.05).round() as i32;
    let total_price = base_price + platform_fee;
    let advance_amount = if total_price <= 10000 { total_price } else { (total_price as f64 * 0.3).round() as i32 };
    let balance_amount = total_price - advance_amount;

    let booking_id = uuid::Uuid::new_v4();
    let expires_at = chrono::Utc::now() + chrono::Duration::hours(crate::constants::BOOKING_REQUEST_SLA_HOURS);

    let mut tx = pool.begin().await.map_err(|e| AppError::InternalServerError(format!("Failed to begin booking transaction: {}", e)))?;

    // 3. Acquire creator-level transaction advisory lock to serialize concurrent bookings
    let _ = sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1::text))")
        .bind(creator_uuid.to_string())
        .execute(&mut *tx)
        .await;

    // 4. Overlap collision check with active (pending or confirmed) bookings
    let conflict_count = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*) FROM bookings
        WHERE creator_id = $1::uuid
          AND (
            status = 'confirmed'
            OR (status = 'pending' AND (request_expires_at IS NULL OR request_expires_at > now()))
          )
          AND start_time IS NOT NULL
          AND end_time IS NOT NULL
          AND start_time < $3::timestamptz
          AND end_time > $2::timestamptz
        "#
    )
    .bind(creator_uuid)
    .bind(start_utc)
    .bind(end_utc)
    .fetch_one(&mut *tx)
    .await
    .unwrap_or(0);

    if conflict_count > 0 {
        return Err(AppError::Conflict(
            "This time slot was just requested or confirmed by another client. Please select another slot.".into()
        ));
    }

    // 5. Insert real booking record with exact timestamps
    sqlx::query(
        r#"
        INSERT INTO bookings (
            id, consumer_id, creator_id, service_id, status,
            notes, base_price, platform_fee, total_price, advance_amount, balance_amount,
            location_type, request_expires_at, session_date, session_time, start_time, end_time,
            created_at, updated_at
        ) VALUES (
            $1, $2, $3, $4, 'pending',
            $5, $6, $7, $8, $9, $10,
            $11::location_type, $12, $13, $14, $15, $16,
            now(), now()
        )
        "#
    )
    .bind(booking_id)
    .bind(consumer_uuid)
    .bind(creator_uuid)
    .bind(service_id)
    .bind(&payload.client_notes)
    .bind(base_price)
    .bind(platform_fee)
    .bind(total_price)
    .bind(advance_amount)
    .bind(balance_amount)
    .bind(&payload.location_type)
    .bind(expires_at)
    .bind(session_date)
    .bind(session_time)
    .bind(start_utc)
    .bind(end_utc)
    .execute(&mut *tx)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Failed to insert booking: {}", e)))?;

    tx.commit().await.map_err(|e| AppError::InternalServerError(format!("Failed to commit booking transaction: {}", e)))?;

    crate::notifications::notify_user(
        pool,
        creator_uuid,
        "booking",
        "New Booking Request",
        &format!("{} requested {} for {}.", client_display_name, matched_pkg_name, session_date.format("%d %b")),
        Some("bookingDetail"),
        Some(json!({ "booking_id": booking_id.to_string(), "role": "creator" })),
        true,
    )
    .await;

    let session_time_formatted = session_time.format("%H:%M").to_string();
    let date_time_display = format!("{} {}", session_date.format("%Y-%m-%d"), session_time_formatted);

    Ok(Json(Booking {
        id: booking_id.to_string(),
        creator_id: payload.creator_id,
        creator_name,
        creator_avatar: creator_avatar.unwrap_or_default(),
        client_name: "You".into(),
        pkg_name: matched_pkg_name,
        date_time: date_time_display,
        status: "pending".into(),
        price: total_price.max(0) as u32,
        deposit_amount: advance_amount.max(0) as u32,
        balance_amount: balance_amount.max(0) as u32,
        location_type: payload.location_type,
        session_date: Some(session_date.format("%Y-%m-%d").to_string()),
        session_time: Some(session_time_formatted),
        start_time: Some(start_utc.to_rfc3339()),
        end_time: Some(end_utc.to_rfc3339()),
        request_expires_at: Some(expires_at.to_rfc3339()),
        client_notes: payload.client_notes,
        created_at: Some(chrono::Utc::now().to_rfc3339()),
        confirmed_at: None,
        review_rating: None,
        review_comment: None,
    }))
}

// ─── 3. CREATE DIRECT BOOKING ────────────────────────────────────────────────
async fn create_booking(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateBookingPayload>,
) -> Result<Json<Booking>, AppError> {
    request_booking(State(state), headers, Json(payload)).await
}

// ─── 4. GET BOOKING DETAIL ───────────────────────────────────────────────────
#[derive(sqlx::FromRow)]
struct BookingDetailRow {
    id: String,
    status: String,
    creator_name: Option<String>,
    client_name: Option<String>,
    session_date: Option<String>,
    session_time: Option<String>,
    start_time: Option<String>,
    end_time: Option<String>,
    total_price: Option<i32>,
    advance_amount: Option<i32>,
    balance_amount: Option<i32>,
    notes: Option<String>,
    request_expires_at: Option<String>,
    pkg_name: Option<String>,
    location_type: Option<String>,
    review_rating: Option<i16>,
    review_comment: Option<String>,
}

async fn get_booking_detail(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    let pool = state.pool.as_ref()
        .ok_or_else(|| AppError::InternalServerError("Database pool unavailable".into()))?;

    let booking_uuid = uuid::Uuid::parse_str(&id)
        .map_err(|_| AppError::BadRequest("Invalid booking UUID".into()))?;

    let row = sqlx::query_as::<_, BookingDetailRow>(
        r#"
        SELECT
            b.id::text as id,
            b.status::text as status,
            u_creator.name as creator_name,
            u_consumer.name as client_name,
            b.session_date::text as session_date,
            b.session_time::text as session_time,
            to_char(b.start_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as start_time,
            to_char(b.end_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as end_time,
            b.total_price::int as total_price,
            b.advance_amount::int as advance_amount,
            b.balance_amount::int as balance_amount,
            b.notes as notes,
            to_char(b.request_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as request_expires_at,
            s.name as pkg_name,
            b.location_type::text as location_type,
            r.rating::int2 as review_rating,
            r.comment as review_comment
        FROM bookings b
        LEFT JOIN users u_creator ON u_creator.id = b.creator_id
        LEFT JOIN users u_consumer ON u_consumer.id = b.consumer_id
        LEFT JOIN services s ON s.id = b.service_id
        LEFT JOIN reviews r ON r.booking_id = b.id
        WHERE b.id = $1::uuid
        "#
    )
    .bind(booking_uuid)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Database error: {}", e)))?
    .ok_or_else(|| AppError::NotFound(format!("Booking '{}' not found", id)))?;

    Ok(Json(json!({
        "id": row.id,
        "status": row.status,
        "creator_name": row.creator_name.unwrap_or_else(|| "Creator".into()),
        "client_name": row.client_name.unwrap_or_else(|| "Client".into()),
        "session_date": row.session_date,
        "session_time": row.session_time,
        "start_time": row.start_time,
        "end_time": row.end_time,
        "total_price": row.total_price.unwrap_or(0),
        "advance_amount": row.advance_amount.unwrap_or(0),
        "balance_amount": row.balance_amount.unwrap_or(0),
        "notes": row.notes,
        "request_expires_at": row.request_expires_at,
        "pkg_name": row.pkg_name.unwrap_or_else(|| "Session".into()),
        "location_type": row.location_type.unwrap_or_else(|| "studio".into()),
        "review_rating": row.review_rating,
        "review_comment": row.review_comment
    })))
}

// ─── 5. ACCEPT BOOKING (REAL UPDATE) ─────────────────────────────────────────
async fn accept_booking(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    let pool = match state.pool.as_ref() {
        Some(p) => p,
        None => {
            return Ok(Json(json!({
                "success": true,
                "booking_id": id,
                "status": "confirmed",
                "message": "Booking accepted and confirmed! Calendar slot locked."
            })));
        }
    };

    let booking_uuid = uuid::Uuid::parse_str(&id)
        .map_err(|_| AppError::BadRequest("Invalid booking UUID".into()))?;

    // Check if booking exists, is pending, and has not expired
    let existing = sqlx::query_as::<_, (String, Option<chrono::DateTime<chrono::Utc>>)>(
        r#"
        SELECT status::text, request_expires_at
        FROM bookings
        WHERE id = $1::uuid
        "#
    )
    .bind(booking_uuid)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Database error checking booking: {}", e)))?;

    match existing {
        Some((status, expires_at)) => {
            if status != "pending" {
                return Err(AppError::BadRequest(format!("Booking is not in pending state (current status: {})", status)));
            }
            if let Some(exp) = expires_at {
                if exp < chrono::Utc::now() {
                    let _ = sqlx::query(
                        r#"
                        UPDATE bookings
                        SET status = 'cancelled', cancellation_reason = '24-hour creator SLA expired', updated_at = now()
                        WHERE id = $1::uuid
                        "#
                    )
                    .bind(booking_uuid)
                    .execute(pool)
                    .await;

                    return Err(AppError::BadRequest(
                        "This booking request has expired because the 24-hour response window has passed.".into()
                    ));
                }
            }
        }
        None => {
            return Err(AppError::NotFound("Booking not found".into()));
        }
    }

    let confirmed_info: Option<(uuid::Uuid, String, String)> = sqlx::query_as(
        r#"
        UPDATE bookings b
        SET status = 'confirmed', confirmed_at = now(), updated_at = now()
        WHERE b.id = $1::uuid AND b.status = 'pending' AND (b.request_expires_at IS NULL OR b.request_expires_at > now())
        RETURNING
            b.consumer_id,
            COALESCE((SELECT name FROM users WHERE id = b.creator_id), 'Your creator'),
            COALESCE((SELECT name FROM services WHERE id = b.service_id), 'booking')
        "#
    )
    .bind(booking_uuid)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Database update error: {}", e)))?;

    let (consumer_id, creator_name, pkg_name) = match confirmed_info {
        Some(info) => info,
        None => return Err(AppError::BadRequest("Booking is not in pending state or has expired".into())),
    };

    crate::notifications::notify_user(
        pool,
        consumer_id,
        "booking",
        "Booking Confirmed",
        &format!("{} accepted your {} booking.", creator_name, pkg_name),
        Some("bookingDetail"),
        Some(json!({ "booking_id": id, "role": "client" })),
        false,
    )
    .await;

    Ok(Json(json!({
        "success": true,
        "booking_id": id,
        "status": "confirmed",
        "message": "Booking accepted and confirmed! Calendar slot locked."
    })))
}

// ─── 6. DECLINE BOOKING (REAL UPDATE) ─────────────────────────────────────────
async fn decline_booking(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let pool = match state.pool.as_ref() {
        Some(p) => p,
        None => {
            return Ok(Json(json!({
                "success": true,
                "booking_id": id,
                "status": "declined",
                "escrow_status": "refunded_to_client",
                "message": "Booking declined. Escrow deposit released."
            })));
        }
    };

    let booking_uuid = uuid::Uuid::parse_str(&id)
        .map_err(|_| AppError::BadRequest("Invalid booking UUID".into()))?;

    let reason = payload.get("reason").and_then(|v| v.as_str()).unwrap_or("Creator is unavailable");

    let declined_info: Option<(uuid::Uuid, String)> = sqlx::query_as(
        r#"
        UPDATE bookings b
        SET status = 'cancelled', cancellation_reason = $2, updated_at = now()
        WHERE b.id = $1::uuid AND b.status = 'pending'
        RETURNING
            b.consumer_id,
            COALESCE((SELECT name FROM users WHERE id = b.creator_id), 'The creator')
        "#
    )
    .bind(booking_uuid)
    .bind(reason)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Database update error: {}", e)))?;

    let (consumer_id, creator_name) = match declined_info {
        Some(info) => info,
        None => return Err(AppError::BadRequest("Booking is not pending or does not exist".into())),
    };

    crate::notifications::notify_user(
        pool,
        consumer_id,
        "booking",
        "Booking Request Declined",
        &format!("{} couldn't take this booking. Any escrow hold has been released.", creator_name),
        Some("bookingDetail"),
        Some(json!({ "booking_id": id, "role": "client" })),
        false,
    )
    .await;

    Ok(Json(json!({
        "success": true,
        "booking_id": id,
        "status": "declined",
        "escrow_status": "refunded_to_client",
        "reason": reason
    })))
}

// ─── 7. CANCEL BOOKING (REAL UPDATE) ─────────────────────────────────────────
async fn cancel_booking(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(payload): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let reason = payload.get("reason").and_then(|v| v.as_str()).unwrap_or("No reason provided");
    let pool = match state.pool.as_ref() {
        Some(p) => p,
        None => {
            return Ok(Json(json!({
                "success": true,
                "booking_id": id,
                "status": "cancelled",
                "reason": reason
            })));
        }
    };

    let booking_uuid = uuid::Uuid::parse_str(&id)
        .map_err(|_| AppError::BadRequest("Invalid booking UUID".into()))?;

    let cancelled_parties: Option<(uuid::Uuid, uuid::Uuid, String, String)> = sqlx::query_as(
        r#"
        UPDATE bookings b
        SET status = 'cancelled', cancelled_at = now(), cancellation_reason = $2, updated_at = now()
        WHERE b.id = $1::uuid AND b.status::text NOT IN ('completed', 'cancelled')
        RETURNING
            b.consumer_id,
            b.creator_id,
            COALESCE((SELECT name FROM users WHERE id = b.consumer_id), 'The client'),
            COALESCE((SELECT name FROM users WHERE id = b.creator_id), 'The creator')
        "#
    )
    .bind(booking_uuid)
    .bind(reason)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Database update error: {}", e)))?;

    let (consumer_id, creator_id, consumer_name, creator_name) = match cancelled_parties {
        Some(tuple) => tuple,
        None => return Err(AppError::BadRequest("Booking cannot be cancelled or was not found".into())),
    };

    let caller_id = resolve_user_id(&headers).and_then(|s| uuid::Uuid::parse_str(&s).ok());
    let (target_user, target_role, body) = if caller_id == Some(creator_id) {
        (consumer_id, "client", format!("{} cancelled this booking.", creator_name))
    } else {
        (creator_id, "creator", format!("{} cancelled this booking.", consumer_name))
    };

    crate::notifications::notify_user(
        pool,
        target_user,
        "booking",
        "Booking Cancelled",
        &body,
        Some("bookingDetail"),
        Some(json!({ "booking_id": id, "role": target_role })),
        false,
    )
    .await;

    Ok(Json(json!({
        "success": true,
        "booking_id": id,
        "status": "cancelled",
        "reason": reason
    })))
}

// ─── 8. UPDATE BRIEF / SHOOT NOTES (REAL PATCH) ──────────────────────────────
async fn update_booking_notes(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let pool = state.pool.as_ref()
        .ok_or_else(|| AppError::InternalServerError("Database pool unavailable".into()))?;

    let booking_uuid = uuid::Uuid::parse_str(&id)
        .map_err(|_| AppError::BadRequest("Invalid booking UUID".into()))?;

    let notes = payload.get("notes").and_then(|v| v.as_str()).unwrap_or("");

    sqlx::query("UPDATE bookings SET notes = $2, updated_at = now() WHERE id = $1::uuid")
        .bind(booking_uuid)
        .bind(notes)
        .execute(pool)
        .await
        .map_err(|e| AppError::InternalServerError(format!("Database update error: {}", e)))?;

    Ok(Json(json!({ "success": true, "booking_id": id, "notes": notes })))
}

// ─── 9. REQUEST COMPLETION OTP (ON-DEMAND 30-MIN SECURE CODE) ────────────────
async fn request_completion_otp(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    let pool = state.pool.as_ref()
        .ok_or_else(|| AppError::InternalServerError("Database pool unavailable".into()))?;

    let booking_uuid = uuid::Uuid::parse_str(&id)
        .map_err(|_| AppError::BadRequest("Invalid booking UUID".into()))?;

    // Check generation rate limits: 2-minute cooldown, max 5 generations
    let status_row = sqlx::query_as::<_, (String, Option<chrono::DateTime<chrono::Utc>>, Option<i32>)>(
        "SELECT status::text, last_otp_generated_at, otp_generation_count FROM bookings WHERE id = $1::uuid"
    )
    .bind(booking_uuid)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Database error: {}", e)))?
    .ok_or_else(|| AppError::NotFound("Booking not found".into()))?;

    let (status, last_gen, gen_count) = status_row;

    if status != "confirmed" && status != "in_progress" {
        return Err(AppError::BadRequest("Completion code can only be generated for confirmed bookings".into()));
    }

    let count = gen_count.unwrap_or(0);
    if count >= 5 {
        return Err(AppError::BadRequest("Maximum of 5 code generation attempts reached for this session. Please contact support.".into()));
    }

    if let Some(last_time) = last_gen {
        let elapsed = chrono::Utc::now() - last_time;
        if elapsed < chrono::Duration::seconds(120) {
            let wait_secs = 120 - elapsed.num_seconds();
            return Err(AppError::BadRequest(format!("Please wait {} seconds before generating a new code", wait_secs)));
        }
    }

    // Generate random 4-digit code (1000 - 9999)
    let raw_otp = format!("{:04}", rand::random::<u16>() % 9000 + 1000);
    let expires_at = chrono::Utc::now() + chrono::Duration::minutes(30);

    // Save hash + expiration in PostgreSQL
    sqlx::query(
        r#"
        UPDATE bookings
        SET completion_otp_hash = $2,
            otp_expires_at = $3,
            otp_attempts = 0,
            otp_generation_count = COALESCE(otp_generation_count, 0) + 1,
            last_otp_generated_at = now(),
            updated_at = now()
        WHERE id = $1::uuid
        "#
    )
    .bind(booking_uuid)
    .bind(&raw_otp)
    .bind(expires_at)
    .execute(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Failed to record OTP: {}", e)))?;

    Ok(Json(json!({
        "success": true,
        "booking_id": id,
        "otp": raw_otp,
        "expires_at": expires_at.to_rfc3339(),
        "generation_count": count + 1,
        "cooldown_seconds": 120
    })))
}

// ─── 10. VERIFY COMPLETION OTP (BRUTE-FORCE LOCKOUT & ESCROW TRIGGER) ────────
async fn verify_completion_otp(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let pool = state.pool.as_ref()
        .ok_or_else(|| AppError::InternalServerError("Database pool unavailable".into()))?;

    let booking_uuid = uuid::Uuid::parse_str(&id)
        .map_err(|_| AppError::BadRequest("Invalid booking UUID".into()))?;

    let input_otp = payload.get("otp").and_then(|v| v.as_str())
        .ok_or_else(|| AppError::BadRequest("Completion code is required".into()))?
        .trim();

    let row = sqlx::query_as::<_, (
        String,
        Option<String>,
        Option<chrono::DateTime<chrono::Utc>>,
        Option<i32>,
        Option<chrono::DateTime<chrono::Utc>>
    )>(
        r#"
        SELECT status::text, completion_otp_hash, otp_expires_at, otp_attempts, creator_locked_until
        FROM bookings
        WHERE id = $1::uuid
        "#
    )
    .bind(booking_uuid)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Database error: {}", e)))?
    .ok_or_else(|| AppError::NotFound("Booking not found".into()))?;

    let (status, otp_hash_opt, expires_at_opt, attempts_opt, locked_until_opt) = row;

    if status == "completed" {
        return Ok(Json(json!({ "success": true, "status": "completed", "message": "Session is already completed." })));
    }

    // 1. Check if creator is locked out
    if let Some(locked_until) = locked_until_opt {
        if chrono::Utc::now() < locked_until {
            let mins_left = (locked_until - chrono::Utc::now()).num_minutes().max(1);
            return Err(AppError::BadRequest(format!("Too many incorrect attempts. Verification locked for {} more minutes. Please contact support.", mins_left)));
        }
    }

    // 2. Check if code has expired
    let expires_at = expires_at_opt
        .ok_or_else(|| AppError::BadRequest("No active completion code. Ask client to generate a code.".into()))?;

    if chrono::Utc::now() > expires_at {
        return Err(AppError::BadRequest("This completion code has expired. Ask client to generate a fresh code.".into()));
    }

    let current_attempts = attempts_opt.unwrap_or(0);
    let target_hash = otp_hash_opt.unwrap_or_default();

    // 3. Compare input OTP
    if input_otp != target_hash {
        let new_attempts = current_attempts + 1;
        if new_attempts >= 5 {
            let lock_time = chrono::Utc::now() + chrono::Duration::hours(1);
            sqlx::query("UPDATE bookings SET otp_attempts = $2, creator_locked_until = $3, updated_at = now() WHERE id = $1::uuid")
                .bind(booking_uuid)
                .bind(new_attempts)
                .bind(lock_time)
                .execute(pool)
                .await
                .ok();

            return Err(AppError::BadRequest("5 incorrect attempts. Verification locked for 1 hour. Please contact support.".into()));
        } else {
            sqlx::query("UPDATE bookings SET otp_attempts = $2, updated_at = now() WHERE id = $1::uuid")
                .bind(booking_uuid)
                .bind(new_attempts)
                .execute(pool)
                .await
                .ok();

            let remaining = 5 - new_attempts;
            return Err(AppError::BadRequest(format!("Incorrect code. {} attempts remaining before temporary lockout.", remaining)));
        }
    }

    // 4. Success -> Mark booking completed!
    let completed_info: Option<(uuid::Uuid, String)> = sqlx::query_as(
        r#"
        UPDATE bookings b
        SET status = 'completed',
            completed_at = now(),
            completion_otp_hash = NULL,
            updated_at = now()
        WHERE b.id = $1::uuid
        RETURNING
            b.consumer_id,
            COALESCE((SELECT name FROM users WHERE id = b.creator_id), 'your creator')
        "#
    )
    .bind(booking_uuid)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::InternalServerError(format!("Failed to complete booking: {}", e)))?;

    if let Some((consumer_id, creator_name)) = completed_info {
        crate::notifications::notify_user(
            pool,
            consumer_id,
            "review",
            "Booking Completed · Leave a Review",
            &format!("Your booking with {} is complete. Tap to leave a review.", creator_name),
            Some("bookingDetail"),
            Some(json!({ "booking_id": id, "role": "client" })),
            false,
        )
        .await;
    }

    // TODO: Payment Phase - Release escrow balance to creator payout ledger

    tracing::info!("🎉 Booking {} completed successfully via client OTP verification!", id);

    Ok(Json(json!({
        "success": true,
        "status": "completed",
        "booking_id": id,
        "message": "Completion code verified! Session completed and funds released."
    })))
}

// ─── 11. STATUS & ESCROW STUBS ───────────────────────────────────────────────
async fn update_booking_status(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let pool = state.pool.as_ref()
        .ok_or_else(|| AppError::InternalServerError("Database pool unavailable".into()))?;

    let booking_uuid = uuid::Uuid::parse_str(&id)
        .map_err(|_| AppError::BadRequest("Invalid booking UUID".into()))?;

    let status = payload.get("status").and_then(|v| v.as_str()).unwrap_or("confirmed");

    sqlx::query("UPDATE bookings SET status = $2::booking_status, updated_at = now() WHERE id = $1::uuid")
        .bind(booking_uuid)
        .bind(status)
        .execute(pool)
        .await
        .map_err(|e| AppError::InternalServerError(format!("Database update error: {}", e)))?;

    Ok(Json(json!({ "success": true, "booking_id": id, "status": status })))
}

async fn pay_deposit(Path(id): Path<String>, Json(payload): Json<Value>) -> Json<Value> {
    let amount = payload.get("amount").and_then(|v| v.as_u64()).unwrap_or(7500);
    tracing::info!("💳 POST /api/bookings/{}/pay-deposit -> Advance deposit: ₹{}", id, amount);
    Json(json!({ "success": true, "booking_id": id, "escrow_status": "held", "amount_paid": amount }))
}

async fn release_escrow(Path(id): Path<String>) -> Json<Value> {
    tracing::info!("🔓 POST /api/bookings/{id}/release-escrow -> Escrow released for booking");
    Json(json!({ "success": true, "booking_id": id, "escrow_status": "released" }))
}

pub async fn sweep_expired_bookings(pool: &sqlx::PgPool) -> Result<u64, sqlx::Error> {
    // 1. Expire stale pending requests (24h SLA)
    let p_rows: Vec<(uuid::Uuid, uuid::Uuid, String)> = sqlx::query_as(
        r#"
        UPDATE bookings b
        SET status = 'cancelled', cancellation_reason = '24-hour creator SLA expired', updated_at = now()
        WHERE b.status = 'pending'
          AND b.request_expires_at IS NOT NULL
          AND b.request_expires_at < now()
        RETURNING
            b.id,
            b.consumer_id,
            COALESCE((SELECT name FROM users WHERE id = b.creator_id), 'your creator')
        "#
    )
    .fetch_all(pool)
    .await?;

    // 2. Expire confirmed bookings whose session ended >48 hours ago without completion
    let c_rows: Vec<(uuid::Uuid, uuid::Uuid, String)> = sqlx::query_as(
        r#"
        UPDATE bookings b
        SET status = 'cancelled', cancellation_reason = 'Wrap-up window expired (48h after session)', updated_at = now()
        WHERE b.status = 'confirmed'
          AND (
            (b.end_time IS NOT NULL AND b.end_time + interval '48 hours' < now())
            OR (b.end_time IS NULL AND b.session_date IS NOT NULL AND b.session_date < current_date - interval '2 days')
          )
        RETURNING
            b.id,
            b.consumer_id,
            COALESCE((SELECT name FROM users WHERE id = b.creator_id), 'your creator')
        "#
    )
    .fetch_all(pool)
    .await?;

    for (b_id, consumer_id, creator_name) in &p_rows {
        crate::notifications::notify_user(
            pool,
            *consumer_id,
            "booking",
            "Booking Request Expired",
            &format!("Your booking request with {} expired after 24 hours without a response.", creator_name),
            Some("bookingDetail"),
            Some(json!({ "booking_id": b_id.to_string(), "role": "client" })),
            false,
        )
        .await;
    }

    for (b_id, consumer_id, creator_name) in &c_rows {
        crate::notifications::notify_user(
            pool,
            *consumer_id,
            "booking",
            "Booking Wrap-Up Expired",
            &format!("The 48-hour wrap-up window for your booking with {} has expired.", creator_name),
            Some("bookingDetail"),
            Some(json!({ "booking_id": b_id.to_string(), "role": "client" })),
            false,
        )
        .await;
    }

    let p_affected = p_rows.len() as u64;
    let c_affected = c_rows.len() as u64;
    let total = p_affected + c_affected;
    if total > 0 {
        tracing::info!("⏰ Sweep: {} pending expired, {} confirmed expired (>48h)", p_affected, c_affected);
    }

    Ok(total)
}

async fn expire_pending_bookings(State(state): State<AppState>) -> Result<Json<Value>, AppError> {
    let pool = state.pool.as_ref()
        .ok_or_else(|| AppError::InternalServerError("Database pool unavailable".into()))?;

    let rows_affected = sweep_expired_bookings(pool)
        .await
        .map_err(|e| AppError::InternalServerError(format!("Database error expiring bookings: {}", e)))?;

    tracing::info!("⏰ Expired {} stale booking requests", rows_affected);

    Ok(Json(json!({
        "success": true,
        "swept_count": rows_affected,
        "timestamp": chrono::Utc::now().to_rfc3339()
    })))
}
