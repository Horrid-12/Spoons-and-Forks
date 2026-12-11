use serde::de::DeserializeOwned;
use std::marker::PhantomData;
use tauri::{plugin::PluginApi, AppHandle, Runtime};

use crate::models::SignInResponse;
use crate::{Error, Result};

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> Result<GoogleAuth<R>> {
    Ok(GoogleAuth(PhantomData))
}

pub struct GoogleAuth<R: Runtime>(PhantomData<fn() -> R>);

impl<R: Runtime> GoogleAuth<R> {
    pub async fn sign_in(&self, _server_client_id: String) -> Result<SignInResponse> {
        Err(Error::UnsupportedPlatform)
    }
}
