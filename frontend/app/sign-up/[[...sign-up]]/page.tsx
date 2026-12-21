// Custom sign-up form — PRODUCTION, wired to our own register/auth endpoints
// (see sign-up-form.tsx: register → email-code verification → phone OTP).
// Consent travels with the register request.
//
// Field map:
//   email     → User.email (verified by email OTP)
//   phone     → User.phone (verified by SMS OTP)
//   username  → the member's public handle (required)
//   password  → bcrypt hash
// First and last names are not collected at sign-up; KYC supplies them from
// the ID document when the seller verifies.
//
// Delivery address is captured at first checkout (both seller + buyer give it,
// so it can be passed to the courier for the waybill).
import SignUpForm from './sign-up-form';

export const metadata = {
  title: 'Create your account — ALL Outdoor',
};

export default function SignUpPage() {
  return (
    <main className="fg-auth">
      <SignUpForm />
    </main>
  );
}
