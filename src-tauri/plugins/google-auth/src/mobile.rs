use serde::de::DeserializeOwned;
use tauri::{
    plugin::{PluginApi, PluginHandle},
    AppHandle, Runtime,
};

use crate::models::{SignInOptions, SignInResponse};
use crate::{Error, Result};

const PLUGIN_IDENTIFIER: &str = "com.spoonsandforks.googleauth";

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> Result<GoogleAuth<R>> {
    let handle = api
        .register_android_plugin(PLUGIN_IDENTIFIER, "GoogleAuthPlugin")
        .map_err(|e| Error::Mobile(e.to_string()))?;
    Ok(GoogleAuth(handle))
}

pub struct GoogleAuth<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> GoogleAuth<R> {
    pub async fn sign_in(&self, server_client_id: String) -> Result<SignInResponse> {
        self.0
            .run_mobile_plugin_async("signIn", SignInOptions { server_client_id })
            .await
            .map_err(|e| Error::Mobile(e.to_string()))
    }
}
