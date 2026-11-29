# Development instructions

This is the standalone Maia nutrition Meal Planner. Read `PROJECT.md` before significant product or storage changes.

- Keep the static HTML, vanilla JavaScript, CSS, JSON, `localStorage`, and service-worker architecture; preserve GitHub Pages and mobile compatibility.
- Preserve the approved 55-recipe/70-batch dataset and optional/integrated carbohydrate behaviour unless explicitly asked to change them.
- Preserve local data. Before changing keys, stored shapes, Weight, or adding Tracking, document and test migration from existing nutrition-test browser data.
- Keep the service worker scoped to this project and bump its cache name when cached assets or data change.
- Use focused changes and no new dependencies without a clear need. Run `node scripts/validate-nutrition.mjs` and relevant `node --check` commands after changes.
- Do not push, deploy, merge, or delete the nutrition-test or legacy production sites without authorisation.
