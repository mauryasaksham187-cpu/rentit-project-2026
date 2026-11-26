'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Mail,
  Lock,
  User,
  Phone,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  Eye,
  EyeOff,
  Check,
  Loader2,
  PackagePlus,
  X,
  FileText,
} from 'lucide-react';
import Input from '@/components/ui/Input';
import { createClient } from '@/lib/supabase/client';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialRole = searchParams.get('role') === 'host' ? 'host' : 'renter';

  const [role, setRole] = useState(initialRole);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hostGearType, setHostGearType] = useState('cameras');
  const [showPassword, setShowPassword] = useState(false);
  const [termsAgreed, setTermsAgreed] = useState(false);

  // Errors & States
  const [nameError, setNameError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [termsError, setTermsError] = useState('');
  const [status, setStatus] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);

  const validate = () => {
    let isValid = true;
    setNameError('');
    setEmailError('');
    setPasswordError('');
    setConfirmError('');
    setTermsError('');

    if (!fullName.trim() || fullName.trim().length < 2) {
      setNameError('Please enter your full name (minimum 2 characters).');
      isValid = false;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email.trim() || !emailRegex.test(email.trim())) {
      setEmailError('Please enter a valid email address.');
      isValid = false;
    }

    if (!password) {
      setPasswordError('Please create a password.');
      isValid = false;
    } else if (password.length < 8) {
      setPasswordError('Password must be at least 8 characters long.');
      isValid = false;
    }

    if (password !== confirmPassword) {
      setConfirmError('Passwords do not match. Please verify.');
      isValid = false;
    }

    if (!termsAgreed) {
      setTermsError('You must agree to the Terms of Service & Community Safety Rules.');
      isValid = false;
    }

    return isValid;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setIsSubmitting(true);
    setStatus(null);

    const normalizedEmail = email.trim().toLowerCase();
    const cleanedPhone = phone.trim();

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            phone: cleanedPhone || null,
            role: 'user', // NEVER allow user to register as admin
            account_type: role === 'host' ? 'host' : 'renter',
            host_primary_gear: role === 'host' ? hostGearType : null,
          },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${
            role === 'host' ? encodeURIComponent('/products?category=' + hostGearType) : '/products'
          }`,
        },
      });

      // Strict Duplicate Email Detection:
      // 1. When Supabase user enumeration protection is enabled, signUp returns user with an empty identities array.
      // 2. When enumeration protection is disabled, Supabase returns error 422 or "User already registered".
      const isDuplicateEmail =
        Boolean(data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) ||
        Boolean(
          error &&
            (error.message?.toLowerCase().includes('already registered') ||
              error.message?.toLowerCase().includes('already exists') ||
              error.status === 422 ||
              error.code === 'user_already_exists')
        );

      if (isDuplicateEmail) {
        setIsSubmitting(false);
        setStatus({
          type: 'info',
          isDuplicate: true,
          message: 'An account with this email address already exists. Please sign in to access your account.',
        });
        return;
      }

      if (error) {
        setIsSubmitting(false);
        setStatus({
          type: 'error',
          message: error.message || 'Registration failed. Please check your information and try again.',
        });
        return;
      }

      // Check if session was immediately created or email verification is required
      if (data?.session) {
        if (cleanedPhone && data.user) {
          try {
            await supabase.from('profiles').update({ phone: cleanedPhone }).eq('id', data.user.id);
          } catch {
            // Profile phone updated via trigger; client update non-critical
          }
        }

        setIsSubmitting(false);
        setStatus({
          type: 'success',
          message:
            role === 'host'
              ? 'Host account registered! Welcome to the Gurugram Host Network. Redirecting...'
              : 'Account registered successfully! Welcome to RentIt. Redirecting to rentals...',
        });

        setTimeout(() => {
          router.push(role === 'host' ? '/products?category=' + hostGearType : '/products');
          router.refresh();
        }, 1200);
      } else {
        setIsSubmitting(false);
        setStatus({
          type: 'success',
          message: `Account created successfully! A verification link has been sent to ${normalizedEmail}. Please check your inbox and verify your email.`,
        });
      }
    } catch (err) {
      setIsSubmitting(false);
      setStatus({
        type: 'error',
        message: 'Network or authentication service error. Please try again.',
      });
    }
  };

  const renterPerks = [
    'Zero upfront equipment costs — rent only the days you need',
    'Free cancellation up to 24 hours prior to scheduled pickup',
    '₹50,000 TrustShield damage coverage included with every booking',
  ];

  const hostPerks = [
    'Earn up to ₹35,000/month listing idle cameras, laptops, or drones',
    'Legally structured digital contracts signed before handover',
    'Every renter is 100% Govt. ID & phone OTP verified in Gurugram',
  ];

  return (
    <div className="w-full max-w-5xl overflow-hidden rounded-3xl border border-[#F4DDD0] bg-white shadow-xl grid grid-cols-1 lg:grid-cols-12">
      {/* ── Left Column: Form & Role Switcher (7 cols on lg) ── */}
      <div className="p-8 sm:p-12 lg:col-span-7 flex flex-col justify-between">
        <div>
          {/* Brand Header */}
          <div className="flex items-center justify-between">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E07A5F] text-white">
                <span className="font-extrabold text-sm">R</span>
              </div>
              <span className="text-xl font-bold tracking-tight text-[#231C18]">
                Rent<span className="text-[#E07A5F]">It</span>
              </span>
            </Link>

            <Link
              href="/"
              className="text-xs font-semibold text-[#5C4D44] hover:text-[#231C18] transition-colors"
            >
              ← Back to Home
            </Link>
          </div>

          {/* Headline */}
          <div className="mt-6">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF2EC] px-3 py-1 text-[11px] font-bold text-[#A44C34] border border-[#F4DDD0]">
              <Sparkles className="h-3 w-3 text-[#E07A5F]" />
              {role === 'host' ? 'Host Your Gear In Gurugram' : 'Gurugram Equipment Network'}
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#231C18]">
              {role === 'host' ? 'List Your Item & Start Earning' : 'Join RentIt'}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#5C4D44] font-normal">
              {role === 'host'
                ? 'Turn unused creative, academic or gaming equipment into safe monthly income.'
                : 'Access premium cameras, laptops, and gear from verified people around you.'}
            </p>
          </div>

          {/* Role Switcher Tabs */}
          <div className="mt-6 grid grid-cols-2 gap-2 rounded-2xl bg-[#FAF2EC] p-1.5 border border-[#F4DDD0]">
            <button
              type="button"
              onClick={() => {
                setRole('renter');
                setStatus(null);
              }}
              className={`rounded-xl py-2.5 text-xs font-bold transition-all cursor-pointer ${role === 'renter'
                ? 'bg-white text-[#231C18] shadow-2xs'
                : 'text-[#5C4D44] hover:text-[#231C18]'
                }`}
            >
              I want to Rent Gear
            </button>
            <button
              type="button"
              onClick={() => {
                setRole('host');
                setStatus(null);
              }}
              className={`rounded-xl py-2.5 text-xs font-bold transition-all cursor-pointer ${role === 'host'
                ? 'bg-white text-[#231C18] shadow-2xs'
                : 'text-[#5C4D44] hover:text-[#231C18]'
                }`}
            >
              I want to List & Earn
            </button>
          </div>

          {/* Role Perks Pill List */}
          <div className="mt-4 rounded-2xl bg-[#FAF9F6] p-3.5 border border-[#F4DDD0]/80">
            <ul className="space-y-1.5 text-xs text-[#5C4D44]">
              {(role === 'renter' ? renterPerks : hostPerks).map((perk, i) => (
                <li key={i} className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-[#E07A5F] shrink-0" />
                  <span>{perk}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Registration Form */}
          <form onSubmit={handleSubmit} className="mt-6 space-y-3.5">
            <Input
              label="Full Name"
              type="text"
              id="reg-name"
              name="name"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (nameError) setNameError('');
              }}
              error={nameError}
              placeholder="e.g. Saksham Sharma"
              icon={User}
              autoComplete="name"
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Email Address"
                type="email"
                id="reg-email"
                name="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError('');
                }}
                error={emailError}
                placeholder="name@example.com"
                icon={Mail}
                autoComplete="email"
                required
              />

              <Input
                label="Phone (WhatsApp OTP)"
                type="tel"
                id="reg-phone"
                name="phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                icon={Phone}
                autoComplete="tel"
              />
            </div>

            {/* Host Specific Item Primary Category Selection */}
            {role === 'host' && (
              <div className="rounded-2xl bg-[#FAF2EC] p-3 border border-[#F4DDD0]">
                <label className="block text-xs font-bold text-[#A44C34] mb-1 items-center gap-1.5">
                  <PackagePlus className="h-4 w-4 text-[#E07A5F]" />
                  Primary Equipment Category to List:
                </label>
                <select
                  value={hostGearType}
                  onChange={(e) => setHostGearType(e.target.value)}
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white py-2 px-3 text-xs font-semibold text-[#231C18] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 cursor-pointer"
                >
                  <option value="cameras">Cameras & Photography Equipment</option>
                  <option value="creator">Drones & Content Creator Gear</option>
                  <option value="electronics">Laptops & Workstations</option>
                  <option value="gaming">Gaming Consoles & Accessories</option>
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative">
                <Input
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  id="reg-password"
                  name="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (passwordError) setPasswordError('');
                  }}
                  error={passwordError}
                  placeholder="Min 8 characters"
                  icon={Lock}
                  autoComplete="new-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3.5 top-8.5 text-[#8A776D] hover:text-[#231C18] p-1 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div>
                <Input
                  label="Confirm Password"
                  type={showPassword ? 'text' : 'password'}
                  id="reg-confirm"
                  name="confirmPassword"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (confirmError) setConfirmError('');
                  }}
                  error={confirmError}
                  placeholder="Re-enter password"
                  icon={Lock}
                  autoComplete="new-password"
                  required
                />
              </div>
            </div>

            {/* Terms of Service Checkbox */}
            <div className="pt-1">
              <div className="flex items-start gap-2 text-xs text-[#5C4D44]">
                <input
                  type="checkbox"
                  id="terms"
                  checked={termsAgreed}
                  onChange={(e) => {
                    setTermsAgreed(e.target.checked);
                    if (termsError) setTermsError('');
                  }}
                  className="mt-0.5 rounded accent-[#E07A5F] cursor-pointer"
                />
                <label htmlFor="terms" className="cursor-pointer">
                  I agree to RentIt&apos;s{' '}
                  <button
                    type="button"
                    onClick={() => setShowLegalModal(true)}
                    className="font-bold text-[#E07A5F] underline inline cursor-pointer"
                  >
                    Terms of Service & Community Safety Rules
                  </button>{' '}
                  and Privacy Policy.
                </label>
              </div>
              {termsError && (
                <p className="mt-1 text-xs text-red-600 font-medium">{termsError}</p>
              )}
            </div>

            {status && (
              <div
                className={`rounded-2xl p-3.5 text-center text-xs font-semibold border ${
                  status.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : status.type === 'error'
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : 'bg-[#FAF2EC] text-[#A44C34] border-[#F4DDD0]'
                }`}
              >
                <p>{status.message}</p>
                {status.isDuplicate && (
                  <div className="mt-2.5 flex justify-center">
                    <Link
                      href={`/login?email=${encodeURIComponent(email.trim().toLowerCase())}`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#E07A5F] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#CC684E] transition-all shadow-2xs"
                    >
                      <span>Sign In with this email</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full mt-3 rounded-full bg-[#E07A5F] py-3.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-[#CC684E] active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Creating Account...</span>
                </>
              ) : (
                <>
                  <span>
                    {role === 'renter' ? 'Start Renting Gear' : 'Start Hosting & Earning (₹)'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        </div>

        <p className="mt-8 text-center text-xs text-[#5C4D44] font-medium">
          Already have an account?{' '}
          <Link href="/login" className="font-bold text-[#E07A5F] hover:underline">
            Log in instead
          </Link>
        </p>
      </div>

      {/* ── Right Column: Editorial Visual (5 cols on lg) ── */}
      <div className="hidden lg:relative lg:col-span-5 lg:flex flex-col justify-between bg-linear-to-br from-[#963E27] via-[#A44C34] to-[#7D2D1B] p-10 text-white overflow-hidden">
        <div className="pointer-events-none absolute -top-20 -right-20 h-64 w-64 rounded-full bg-[#F8DFD2]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 -left-20 h-64 w-64 rounded-full bg-[#E07A5F]/30 blur-3xl" />

        <div className="absolute inset-0 z-0 opacity-20">
          <Image
            src="https://images.unsplash.com/photo-1508614589041-895b88991e3e?auto=format&fit=crop&w=1200&q=80"
            alt="Creator"
            fill
            className="object-cover"
          />
        </div>

        <div className="relative z-10">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-[#F8DFD2] backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5" />
            <span>{role === 'renter' ? 'Creator Community' : 'Host Guarantee'}</span>
          </div>

          <h2 className="mt-6 text-2xl font-extrabold leading-tight text-white">
            {role === 'renter'
              ? '“RentIt gave me access to high-end cameras and lenses without spending lakhs upfront.”'
              : '“I earned ₹32,000 last month renting my spare drone and lenses to verified Gurugram filmmakers.”'}
          </h2>

          <p className="mt-4 text-xs text-stone-200 leading-relaxed font-normal">
            Join thousands of verified creators, students, and professionals in Gurugram building a trusted circular economy.
          </p>
        </div>

        <div className="relative z-10 border-t border-white/15 pt-6 space-y-2.5 text-xs text-stone-200">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#F8DFD2] shrink-0" />
            <span>Free TrustShield Insurance On Every Booking</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#F8DFD2] shrink-0" />
            <span>Automated Refundable Security Deposit Escrow</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#F8DFD2] shrink-0" />
            <span>Legally Structured Digital Rental Agreements</span>
          </div>
        </div>
      </div>

      {/* Safety Rules Modal */}
      {showLegalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#231C18]/50 backdrop-blur-xs"
            onClick={() => setShowLegalModal(false)}
          />
          <div className="relative w-full max-w-md rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-[#F4DDD0] z-10 text-left">
            <div className="flex items-center justify-between pb-3 border-b border-[#F4DDD0]">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-[#E07A5F]" />
                <h3 className="text-base font-bold text-[#231C18]">Community Rules & Terms</h3>
              </div>
              <button
                onClick={() => setShowLegalModal(false)}
                className="rounded-full p-1 text-[#8A776D] hover:text-[#231C18]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs text-[#5C4D44] max-h-[50vh] overflow-y-auto">
              <p>• All users must verify their identity with a valid Government ID.</p>
              <p>• Handover checklists with photos must be completed at pickup and return.</p>
              <p>• Security deposits are held securely and refunded promptly upon return.</p>
              <p>• TrustShield provides ₹50,000 damage coverage during active reservations.</p>
            </div>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setTermsAgreed(true);
                  setShowLegalModal(false);
                }}
                className="rounded-full bg-[#E07A5F] px-5 py-2 text-xs font-bold text-white hover:bg-[#CC684E]"
              >
                Accept & Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[90vh] flex items-center justify-center bg-[#FDF9F6]">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#E07A5F] border-t-transparent" />
        </div>
      }
    >
      <div className="min-h-[90vh] bg-[#FDF9F6] flex items-center justify-center p-4 sm:p-6 lg:p-10">
        <RegisterForm />
      </div>
    </Suspense>
  );
}
