# Project status

This repository is the active standalone nutrition Meal Planner, derived from `sudo-ant/Meal-planner` branch `codex/maia-nutrition` at commit `7f01b1e1e100bad82d24813b27fef7321c942694`. It is a provisional personal-use PWA with 51 recipes and 64 batch options. Maia removed four recipes before first use; the remaining yields, carbohydrate classifications, notes, and shopping rules are unchanged.

Plan selects recipes, approved batches, optional carbohydrates, and up to two cooking occasions where eligible. Shop aggregates selected ingredients and tracks Bought and At home. Cook shows the selected instructions and progress. Recipes browses the catalogue. Tracking records daily plan adherence, gym attendance, water litres, and separate long-term weight history and progress. Other metrics and sources may be added later.

## Storage audit

The app uses these `localStorage` keys. Values are JSON. None has the same name as a legacy production key; production uses the same names *without* `.nutrition`.

| Key | Contents | Persistence |
| --- | --- | --- |
| `studentFoodPlanner.nutrition.currentWeek` | Version 3 plan: creation time, selected recipe and batch IDs, repeat and cooked counts, optional-carb and choice selections, Bought ingredient IDs. Version 2 weeks are read and normalised. | Cleared on New week. |
| `studentFoodPlanner.nutrition.atHome` | Version 1 list of At-home ingredient IDs. | Kept on New week. |
| `studentFoodPlanner.nutrition.hideBought` | Boolean Shop display preference. | Kept on New week. |
| `studentFoodPlanner.nutrition.tracking` | Canonical Tracking dataset `{schemaVersion: 3, records: [...]}`. | Kept on New week. |
| `studentFoodPlanner.nutrition.weightEntries` | Legacy array of `{date, weight}` check-ins. Read once as a migration fallback; never changed or deleted by this app. | Kept untouched. |
| `studentFoodPlanner.nutrition.tracking.backup.v1` | Raw copy of the canonical v1 Tracking dataset, written before its first v2 migration. | Kept for recovery. |
| `studentFoodPlanner.nutrition.tracking.backup.v2` | Raw copy of the canonical v2 Tracking dataset, written before its first v3 migration. | Kept for recovery. |

GitHub Pages project paths under `sudo-ant.github.io` share one browser origin and therefore share `localStorage`. Existing plan data and legacy Weight entries at `/Meal-planner-nutrition-test/` are therefore available at `/Meal-planner-nutrition/` in the **same browser and profile**. The test site is no longer active and must not be used once Tracking is live: it can still write the old Weight key but cannot see new Tracking records. The legacy Meal Planner's unprefixed keys do not collide by name.

Tracking version 3 is `{schemaVersion: 3, records: [...]}`. Every record has a stable `id`, `metric`, ISO `date`, `value`, `unit`, and `source`. Weight records retain their v1 structure exactly: numeric positive `value` in `kg`, with `source: "manual"` or `"legacy_weight"`. Daily records also have a calendar `day` (`YYYY-MM-DD`). `plan_followed` and `gym_attendance` store explicit boolean `true`/`false` with `unit: "yes_no"`; a missing record means not recorded. Gym means attendance, not an exercise requirement. `water_litres` stores a nonnegative numeric litre value with `unit: "litres"`, including zero. Each daily metric has at most one record per day. Saving a day updates the existing metric IDs, creates deterministic IDs for new values, or clears records explicitly set to Not recorded.

Opening canonical v2 data validates it, writes the exact raw v2 JSON to `studentFoodPlanner.nutrition.tracking.backup.v2`, then writes v3 with weight, plan, and gym record objects unchanged. Old `water_cups` test records are removed without conversion. Reopening v3 does nothing. Canonical v1 data first receives a raw v1 backup and a v2 upgrade, then follows the v2-to-v3 path. A conflicting pre-existing backup, failed backup write, invalid data, or failed canonical write stops that migration step without replacing its input. If the canonical key is absent, valid old Weight entries are copied directly into v3 once; their IDs are deterministic from index and timestamp, and the old key stays untouched. Once canonical Tracking exists, reloading never reimports deleted or edited old entries. Invalid old or canonical data is not overwritten. Writes fail closed if storage changes in another tab or cannot save.

Daily summaries use the last 7 or 30 calendar days including today. Plan shows Yes days, recorded Yes/No days, and Yes percentage over recorded days only. Gym shows attendance days only. Water shows average litres per recorded water day and its recorded-day count; zero counts as recorded. Missing days are excluded rather than counted as No or zero. Daily History shows the 7 newest recorded dates by default and can expand to all dates. Weight remains separate, with 30-day and 90-day change and an All-history chart by default; 1-, 3-, and 6-month filters remain available.

Export downloads the entire v3 Tracking dataset as JSON with `appId`, `schemaVersion`, and `exportedAt`. Import accepts valid v1 and v2 exports, discarding v2 cup records without conversion, and validates the complete file before writing. It merges new IDs, skips identical IDs, and rejects conflicting IDs or daily metric/date collisions without changing saved data. Importing the same backup twice adds no duplicates. Before a future schema upgrade, make a raw backup under `studentFoodPlanner.nutrition.tracking.backup.vN`; never overwrite a different backup. A failed upgrade must leave the canonical value unchanged, and repeating a completed upgrade must be a no-op.

There is no account, sync, backend, or automatic transfer across browsers, profiles, devices, or domains. Clearing site data can remove local history. Keep exported JSON backups outside the browser. Future cloud or device imports need a deliberate source and identity strategy; none are implemented now.

## Data provenance

The signed-off, provisional nutrition proposal and manifest are in `build/`. The reviewed legacy source was `sudo-ant/Meal-planner` `data/recipes.json`, Git blob `bf1b9524b8346cd6650f0beb138bef59fdbe5b63`. Six approved recipes were omitted in that proposal. Before first use, Maia also removed `bean_veg_one_pot`, `sopa_de_lentejas`, `lentil_bolognese`, and `french_style_green_lentil_stew` (six batch options total); this empties the Vegetarian / Eggs group. The original build artefacts remain unchanged as provenance. `node scripts/validate-nutrition.mjs` checks the resulting counts, removals, remaining yields and carb classes, recipe guidance, references, fractional units, and Shop selection behaviour without reading the legacy repository.

Pulses and edamame alone do not trigger a C badge. Optional carbs can be omitted from the recipe and Shop; integrated carbs remain required. Real-world feedback is still needed on portions, satiety, practicality, and leftovers.
