use serde::{Deserialize, Serialize};

/// Payload sent to the Kotlin plugin.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignInOptions {
    /// Google **Web** OAuth client ID, also used as the ID token audience.
    pub server_client_id: String,
}

/// ID token returned by the Credential Manager Google ID flow.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignInResponse {
    pub id_token: String,
    #[serde(default)]
    pub email: Option<String>,
}
