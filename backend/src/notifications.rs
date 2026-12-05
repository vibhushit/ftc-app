use serde_json::Value;

/// Best-effort helper to insert an in-app notification row into `public.notifications`.
/// Never fails the caller's primary booking or review transaction.
pub async fn notify_user(
    pool: &sqlx::PgPool,
    user_id: uuid::Uuid,
    notif_type: &str,
    title: &str,
    body: &str,
    action_screen: Option<&str>,
    action_data: Option<Value>,
    is_urgent: bool,
) {
    let res = sqlx::query(
        r#"
        INSERT INTO public.notifications (
            user_id,
            type,
            title,
            body,
            action_screen,
            action_data,
            is_read,
            is_urgent
        )
        VALUES ($1, $2::notif_type, $3, $4, $5, $6, false, $7)
        "#,
    )
    .bind(user_id)
    .bind(notif_type)
    .bind(title)
    .bind(body)
    .bind(action_screen)
    .bind(action_data)
    .bind(is_urgent)
    .execute(pool)
    .await;

    if let Err(e) = res {
        tracing::warn!("⚠️ Failed to insert notification for user {}: {:?}", user_id, e);
    }
}
