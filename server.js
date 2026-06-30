/* =========================================================
   Nimbus Auth — server.js
   Local development entry point. Boots the shared Express
   app (see app.js) on a port with app.listen().

   For Vercel deployment, see api/index.js instead — Vercel
   calls the exported app directly as a serverless function
   and never runs this file.
   ========================================================= */

const app = require('./app');

const PORT = process.env.PORT || 4000;

app.listen(PORT, () => {
  console.log(`Nimbus auth server running at http://localhost:${PORT}`);
});
