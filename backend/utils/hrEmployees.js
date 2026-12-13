// The one employee directory for this app: HR-Forms's external employees API
// (HR_EMPLOYEES_URL + HR_EMPLOYEES_API_KEY). Every employee list reads from
// here — ticket CC picker, travel form, renewal forms (/api/employee) and the
// login department lookup — so they all show the same current people, in
// alphabetical order. Only the fields this app needs are kept; personal
// email, mobile, CTC etc. stay in HR-Forms. Cached for 5 minutes, so a
// joiner / leaver in HR-Forms shows up here within 5 minutes.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CACHE_TTL_MS = 5 * 60 * 1000;

let cache = { data: null, fetchedAt: 0 };

const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

// Current employees: { name, email, empId, dept, designation, reportingHead, location }.
async function getHrDirectory() {
  const now = Date.now();
  if (cache.data && now - cache.fetchedAt < CACHE_TTL_MS) return cache.data;

  const res = await fetch(process.env.HR_EMPLOYEES_URL, {
    headers: { "x-api-key": process.env.HR_EMPLOYEES_API_KEY },
  });
  if (!res.ok) throw new Error(`HR-Forms responded with ${res.status}`);
  const { data: records = [] } = await res.json();

  const data = records
    .filter((r) => r.is_current)
    .map((r) => ({
      name: String(r.full_name || "").trim().replace(/\s+/g, " "),
      email: String(r.official_email || r.email || "").trim().toLowerCase(),
      empId: String(r.employee_id || "").trim(),
      dept: r.department || "",
      designation: r.designation || "",
      reportingHead: String(r.reporting_head || "").trim(),
      location: r.location || "",
    }))
    .filter((e) => e.name)
    .sort(byName);

  cache = { data, fetchedAt: now };
  return data;
}

// For the ticket CC picker, ticket designations and the login department
// lookup: one entry per official email.
async function getHrEmployees() {
  const seen = new Set();
  return (await getHrDirectory())
    .filter((e) => EMAIL_RE.test(e.email))
    .filter((e) => (seen.has(e.email) ? false : (seen.add(e.email), true)))
    .map(({ name, email, designation, dept }) => ({ name, email, designation, dept }));
}

module.exports = { getHrDirectory, getHrEmployees, byName };
