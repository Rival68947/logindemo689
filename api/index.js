/* =========================================================
   Nimbus Auth — api/index.js
   Vercel serverless function entry point. Vercel's Node
   runtime accepts an Express app exported directly as the
   request handler, so this file just re-exports app.js.

   vercel.json routes every /api/* request here; the routes
   themselves (e.g. /api/signup) are defined in app.js.
   ========================================================= */

module.exports = require('../app');
