CUSTOMER VEHICLE MANAGEMENT BACKEND (ABDUL)

Included changes
----------------
1. server/server.js
   Adds authenticated customer vehicle CRUD endpoints.
2. server/migrations/005_customer_vehicle_management.sql
   Creates the customer_vehicles table and indexes.
3. server/database.sql
   Updates the reference schema with the same customer_vehicles table.
4. This README.

IMPORTANT: Apply the new migration to your existing PostgreSQL database before
testing the new endpoints. Do not rerun database.sql against an existing
database as a substitute for applying the migration.

Apply migration (PowerShell)
----------------------------
From the project root, run:

  psql -U postgres -d arctic_auto_clinic -f server/migrations/005_customer_vehicle_management.sql

Use your actual PostgreSQL username/database name if they differ. The migration
is safe to run more than once because it uses IF NOT EXISTS.

Restart backend
---------------
From the server directory:

  node server.js

API endpoints
-------------
All endpoints require:
  Authorization: Bearer <customer_token>

1. GET /api/customers/me/vehicles
   Lists only the logged-in customer's vehicles.

2. POST /api/customers/me/vehicles
   JSON body:
   {
     "make": "Toyota",
     "model": "Corolla",
     "registration": "ABC-123",
     "year": 2018,
     "color": "White",
     "nickname": "Family car"
   }
   Required: make, model, registration.
   Optional: year, color, nickname.

3. GET /api/customers/me/vehicles/:id
   Gets one vehicle only if it belongs to the logged-in customer.

4. PATCH /api/customers/me/vehicles/:id
   Accepts one or more of: make, model, registration, year, color, nickname.

5. DELETE /api/customers/me/vehicles/:id
   Deletes one vehicle only if it belongs to the logged-in customer.

Security and validation
-----------------------
- Customer identity comes from the verified customer JWT, not from request body.
- Queries always scope vehicle access by req.customer.id.
- Other customers' vehicle IDs return 404 and cannot be read, edited or deleted.
- Duplicate registration numbers within one customer account return 409.
- Invalid input returns 400.
- No frontend files were changed.

Suggested manual tests
----------------------
- Without a token: each endpoint should return 401.
- With a customer token: add a vehicle, list it, get it by ID, update it,
  then delete it.
- Try another customer's vehicle ID: GET/PATCH/DELETE should return 404.
- Try adding the same registration twice for one customer: second request 409.
- Try an invalid year or missing required field: request should return 400.

The endpoints have been syntax-checked with Node.js. Database/API integration
tests still need to be run against your local PostgreSQL database.
