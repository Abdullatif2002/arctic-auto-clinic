# Abdul – Public Booking API Backend Update

## Changed files
- `server/server.js` – public booking API now requires `serviceId`, checks that the service exists and is active, and stores both the service name snapshot and `service_id`.
- `server/database.sql` – updated clean-install schema with the services table and the booking-to-service relationship.
- `server/migrations/001_link_bookings_to_services.sql` – migration for an existing database; preserves existing booking records.

## Important: apply the migration before restarting the backend

From the project root in PowerShell, run:

```powershell
psql -U postgres -d arctic_auto_clinic -f .\server\migrations\001_link_bookings_to_services.sql
```

Then restart the backend:

```powershell
cd server
node server.js
```

The public booking API now expects this field in its JSON request:

```json
{
  "customerName": "Test Customer",
  "email": "customer@example.com",
  "phone": "0401234567",
  "registration": "ABC-123",
  "serviceId": 1,
  "date": "2026-12-20",
  "message": "Optional message"
}
```

`serviceId` must be the ID of an active row in the `services` table. Missing or malformed IDs return HTTP 400; a missing or inactive service returns HTTP 404. The API stores the selected service name in the existing `service` column as well as its ID in `service_id`, so the current admin booking screen can continue displaying the service name.

The existing public form still sends its old static service values. It will need Ainun's separate frontend update to load services from `GET /api/services` and submit `serviceId`.
