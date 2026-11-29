# Maia's Nutrition Meal Planner

The active, provisional nutrition Meal Planner is a mobile-first static PWA at [sudo-ant.github.io/Meal-planner-nutrition/](https://sudo-ant.github.io/Meal-planner-nutrition/). It supports Plan → Shop → Cook → Recipes → Tracking with 51 recipes and 64 batch options after four pre-use recipe removals. Optional carbohydrates start unselected and enter Shop only when chosen; integrated carbohydrates remain part of their recipes. The current portions and wording await real-world feedback.

## Run and validate

Serve this repository root with a static HTTP server, then open `/`. For example:

```text
python -m http.server 8000
node scripts/validate-nutrition.mjs
node --test scripts/test-tracking.cjs
node --check app.js
node --check tracking.js
node --check service-worker.js
node --check scripts/validate-nutrition.mjs
```

No package installation or build step is needed. The app loads `data/recipes.json` and `data/ingredients.json` with relative URLs. `build/` retains the approved proposal and manifest used by the validator. The original one-time builder depends on a reviewed legacy recipe source, so it is not part of this independent repository. Future recipe revisions should be reviewed and validated here.

## Deployment

The permanent GitHub Pages URL is `https://sudo-ant.github.io/Meal-planner-nutrition/`, published from this repository's `main` branch root. Keep the existing `Meal-planner` production site and `Meal-planner-nutrition-test` site separate. The test site is no longer the active app: **do not keep using it once Tracking is live**, because both nutrition sites share browser storage keys. The manifest, data fetches, and service worker use relative paths. The service worker controls only this repository path and has its own cache namespace. Bump its cache name when cached runtime files or data change.

## Local data

Tracking schemaVersion 3 stores weight plus daily plan Yes/No, gym attendance Yes/No, and water litres. Missing daily records remain unrecorded; summaries exclude missing days. On first open, v2 data is backed up raw; weight, plan, and gym records are preserved, while old water-cup test records are dropped without conversion. Existing v1 weight data also migrates safely. Export/import handles the complete v3 dataset with validation, duplicate prevention, and conflict rejection. See [PROJECT.md](PROJECT.md) for the full schema, storage audit, migration rules, and backup/restore behaviour. Local state is browser and origin specific. Export Tracking JSON regularly, especially before changing devices or clearing browser data.

The approved pasta/noodle target is about 80 g cooked per person. Approximately 40 g dry per person is the current practical trial amount, capped by the recipe's earlier amount; it is not an exact cooked-to-dry conversion.
