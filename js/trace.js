// Timings and device facts for the local test server (test/phone.mjs). On the
// published site nobody listens, so this does nothing and sends nothing.
export const trace = (what, facts) => { try { window.smtsTrace?.({ [what]: facts }); } catch {} };
