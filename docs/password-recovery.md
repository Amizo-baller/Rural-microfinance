# Password recovery

From Welcome back, choose **Forgot password?**, enter the registered email or phone, and request reset instructions. The recovery screen accepts the reset code, a new password, and confirmation. Successful reset clears the sensitive fields and offers **Back to sign in**; it does not automatically authenticate the user. Expired or invalid codes stay on the recovery screen with an option to request another reset.

The existing API enforces password strength, expiring reset tokens, and revocation of refresh tokens after a password change. No passwords or reset tokens are logged by the recovery screen.

## Local development

The existing API returns a reset token only when `NODE_ENV=development`. A development client (`__DEV__`) can use that returned token directly to display the new-password step without email delivery. The screen explicitly labels this local recovery path. Release clients ignore this response field. This development API behavior is not suitable for public deployment.

## Production delivery

### Direct email with Resend

The API supports direct email delivery through Resend's HTTPS API. No new APK or
hosted reset page is needed: the email contains the existing 60-minute reset code,
which the account owner pastes into the app's **Reset code** field.

Deploy the updated backend, then set these values in the Render API service's
Environment settings (never in mobile `EXPO_PUBLIC_` settings):

| Setting | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `PASSWORD_RESET_PROVIDER` | `resend` |
| `RESEND_API_KEY` | A Resend API key with permission to send email; enter privately in Render. |
| `PASSWORD_RESET_FROM` | A sender on your verified sending domain, such as `Rural Microfinance <reset@your-domain>`. |

Resend requires an authorized sender. Follow its [domain setup](https://resend.com/docs/dashboard/domains/introduction)
and [email API documentation](https://resend.com/docs/api-reference/emails/send-email).
Do not use an arbitrary Gmail address as the sender. The recipient is always the
email on the existing account, including when recovery is requested by phone.
Phone-only accounts require an administrator-assisted contact recovery process
or the existing SMS-capable custom webhook; this email option does not send SMS.

Save the Render settings and redeploy. Use **Forgot password?** with an account
whose mailbox you control, verify receipt, paste the code into the app, choose a
new password, and sign in. Provider acceptance alone does not establish inbox
delivery. Failed delivery revokes the generated reset token; errors never expose
the provider response, API key, or reset code. No email was sent by automated tests.

### Existing custom webhook

Configure `PASSWORD_RESET_WEBHOOK_URL` with the delivery service and `PASSWORD_RESET_URL` with the app's hosted `/reset-password` page. The webhook receives a reset URL containing `?token=...`; deliver that link to the account owner. The new Expo route accepts that token and opens the new-password screen. A configured native deep link to `/reset-password?token=...` can also use the same route. Production still requires a delivery provider; this change does not configure one or claim that email delivery is operational.

Set `PASSWORD_RESET_PROVIDER=webhook` (or leave it unset for compatibility) for
this option. Setting the webhook URL to an email API directly does not work:
the custom webhook payload is different from an email provider's send request.

## Verification

Mobile TypeScript passes. The browser regression covers empty identifiers, password mismatch without submission, expired-token feedback, successful completion, clearing password fields, return to sign-in, and the disabled development shortcut in release mode. Existing backend authentication tests pass. Physical-phone password entry and successful login require the user; no existing account password was changed during implementation.
