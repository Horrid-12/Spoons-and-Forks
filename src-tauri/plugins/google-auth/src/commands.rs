use tauri::{command, AppHandle, Runtime};

use crate::models::SignInResponse;
use crate::{GoogleAuthExt, Result};

#[command]
pub(crate) async fn sign_in<R: Runtime>(
    app: AppHandle<R>,
    server_client_id: String,
) -> Result<SignInResponse> {
    app.google_auth().sign_in(server_client_id).await
}
