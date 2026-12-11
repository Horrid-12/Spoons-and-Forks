package com.spoonsandforks.googleauth

import android.app.Activity
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

@InvokeArg
class SignInOptions {
    lateinit var serverClientId: String
}

/**
 * Native Google Sign-In on Android using Credential Manager.
 *
 * Returns a Google ID token; the Supabase session is created on the JS side with
 * `signInWithIdToken`, so no client secret is ever needed on the device.
 */
@TauriPlugin
class GoogleAuthPlugin(private val activity: Activity) : Plugin(activity) {
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val signInInProgress = AtomicBoolean(false)

    @Command
    fun signIn(invoke: Invoke) {
        val args = invoke.parseArgs(SignInOptions::class.java)

        if (args.serverClientId.isBlank()) {
            invoke.reject("Missing Google server client ID", "missing_client_id")
            return
        }

        if (!signInInProgress.compareAndSet(false, true)) {
            invoke.reject("A Google sign-in is already in progress", "sign_in_in_progress")
            return
        }

        scope.launch {
            try {
                val credentialManager = CredentialManager.create(activity)
                val googleIdOption = GetGoogleIdOption.Builder()
                    .setServerClientId(args.serverClientId)
                    .setFilterByAuthorizedAccounts(false)
                    .setAutoSelectEnabled(false)
                    .build()
                val request = GetCredentialRequest.Builder()
                    .addCredentialOption(googleIdOption)
                    .build()

                val result = credentialManager.getCredential(activity, request)
                val credential = result.credential

                if (credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                    invoke.reject("Unexpected credential type: ${credential.type}", "unexpected_credential")
                    return@launch
                }

                val googleIdToken = GoogleIdTokenCredential.createFrom(credential.data)
                val response = JSObject()
                response.put("idToken", googleIdToken.idToken)
                invoke.resolve(response)
            } catch (e: GetCredentialCancellationException) {
                invoke.reject("Google sign-in was cancelled", "cancelled")
            } catch (e: NoCredentialException) {
                invoke.reject("No Google account is available on this device", "no_credentials")
            } catch (e: GoogleIdTokenParsingException) {
                invoke.reject("Google returned an unreadable ID token", "invalid_token")
            } catch (e: GetCredentialException) {
                invoke.reject(e.errorMessage?.toString() ?: "Google sign-in failed", "sign_in_failed", e)
            } catch (e: Exception) {
                invoke.reject(e.message ?: "Google sign-in failed", "sign_in_failed", e)
            } finally {
                signInInProgress.set(false)
            }
        }
    }
}
