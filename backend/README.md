# وصلني مصر — Backend

The mobile app currently contains only a prototype UI. This folder is the foundation for the real service.

## Required infrastructure
- Supabase project: PostgreSQL database, Auth, Realtime and Storage.
- Real map: OpenStreetMap data rendered with proper attribution; routing can use a routing provider such as OSRM. Do not scrape Google Maps tiles.
- Real places: import verified OpenStreetMap/Overpass place records or onboard merchants directly. External place records are discovery listings only; do not imply that a business has partnered with Wassalni unless the owner verifies it.
- Android location permission and explicit user consent for courier live location.

## Database
Run `supabase/schema.sql` in the Supabase SQL Editor. It creates customer, merchant, courier and admin profiles; addresses; stores; products; COD orders; delivery assignments; and courier location history with row-level security.

Create a Storage bucket called `store-assets` for store and product images. Configure upload policies before enabling merchant image uploads.

## Mobile environment
Copy `mobile/.env.example` to `mobile/.env` and fill in the Supabase project URL and anon/public key. The anon key is intended for client use only; never ship the service-role key.

## Production gates (not yet complete)
1. Connect a real Supabase project and apply the schema.
2. Configure authentication, phone verification and admin role provisioning securely.
3. Add verified merchant onboarding and moderation.
4. Integrate map display, address geocoding, route calculation and opt-in courier tracking.
5. Implement server-side order creation and price/stock validation (never trust totals sent by a phone).
6. Test with real merchants and couriers in one launch city before nationwide rollout.

The schema is a starting point, not a claim that a live backend has already been provisioned.
