// Backward-compatible shim. The real dataset lives in
// `./datasets/saas-customers.js` along with the other demo scenarios.
// Existing imports of `./mock-data.js` keep working unchanged.

export {
  generateCustomers,
  columns,
  COMPANIES,
  SUFFIX,
  FAMILY,
  GIVEN,
  PLANS,
  PLAN_MRR,
  STATUSES,
  MEMOS,
  INDUSTRIES,
} from './datasets/saas-customers.js';

export { makeRng } from './datasets/_rng.js';
