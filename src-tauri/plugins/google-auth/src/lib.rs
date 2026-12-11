use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

mod commands;
mod error;
mod models;

#[cfg(target_os = "android")]
mod mobile;
#[cfg(not(target_os = "android"))]
mod desktop;

#[cfg(target_os = "android")]
use mobile::GoogleAuth;
#[cfg(not(target_os = "android"))]
use desktop::GoogleAuth;

pub use error::{Error, Result};
pub use models::{SignInOptions, SignInResponse};

pub trait GoogleAuthExt<R: Runtime> {
    fn google_auth(&self) -> &GoogleAuth<R>;
}

impl<R: Runtime, T: Manager<R>> GoogleAuthExt<R> for T {
    fn google_auth(&self) -> &GoogleAuth<R> {
        self.state::<GoogleAuth<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("google-auth")
        .invoke_handler(tauri::generate_handler![commands::sign_in])
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let google_auth = mobile::init(app, api)?;
            #[cfg(not(target_os = "android"))]
            let google_auth = desktop::init(app, api)?;
            app.manage(google_auth);
            Ok(())
        })
        .build()
}
