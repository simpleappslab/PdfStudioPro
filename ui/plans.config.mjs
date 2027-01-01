// Monetisation settings for PDF Studio Pro. Edit these values, then redeploy.
//
// licensePublicKey: run `node scripts/license-keys.mjs init` once, keep the private
//   key file it writes somewhere safe (never commit it), and paste the public key here.
// checkout: paste a hosted checkout link per plan (Stripe Payment Links, Lemon Squeezy,
//   Paddle or Razorpay Payment Pages). Empty links show "Coming soon".
// trialUsesPerDay: how often a day the Pro tools are free. 0 means nothing is for sale yet: every tool is
//   free without a limit, and prices, Pro labels and the Go Pro button stay hidden. Set it once people can pay.
const config = {
  licensePublicKey: '',
  trialUsesPerDay: 0,
  supportEmail: 'support@briskscalar.com',
  plans: [
    {
      id: 'free',
      name: 'Free',
      price: '$0',
      cadence: 'forever',
      features: ['View, annotate and sign', 'Merge, split, rotate, compress', 'OCR, redaction and compare', 'A few free Pro tool uses every day'],
    },
    {
      id: 'pro',
      name: 'Pro',
      price: '$7.99',
      cadence: 'per month, or $59 a year',
      highlight: true,
      features: ['Unlimited Pro tools', 'PDF to Word and Excel', 'Page numbers, headers and Bates', 'Stamps, crop, insert and duplicate pages'],
      checkout: '',
      checkoutYearly: '',
    },
    {
      id: 'lifetime',
      name: 'Lifetime',
      price: '$99',
      cadence: 'one payment',
      features: ['Everything in Pro, forever', 'All future offline tools', 'Use on up to 3 devices'],
      checkout: '',
    },
    {
      id: 'team',
      name: 'Teams',
      price: '$10',
      cadence: 'per user a month, billed yearly',
      features: ['Everything in Pro', 'Central billing and invoices', 'Priority support'],
      checkout: '',
    },
  ],
};

export default config;

/** False while every tool is free. */
export const selling = config.trialUsesPerDay > 0;
