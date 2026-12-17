# Arctic Auto Clinic

A full-stack automotive service management platform that allows customers to book vehicle maintenance services, manage their vehicles, track bookings, and make online payments. Administrators can manage services, bookings, invoices, and payments through a dedicated dashboard.

## Project Overview

Arctic Auto Clinic is designed to simplify the vehicle service booking process by connecting customers with an automotive service center through a modern web application.

The platform provides separate customer and administrator experiences, authenticated booking management, service availability, invoice generation, and Stripe-powered online payments.

## Main Features

### Customer Features
- Customer registration and login.
- Secure customer authentication.
- Customer profile management.
- Profile picture management.
- Add and manage registered vehicles.
- Browse available automotive services.
- Check live booking availability.
- Create authenticated service bookings.
- View booking history.
- Cancel or reschedule eligible bookings.
- View payment history and invoices.
- Pay invoices through Stripe Checkout.

### Admin Features
- Secure administrator login.
- Admin dashboard.
- Manage service bookings.
- Manage automotive services.
- View and manage customer bookings.
- Update booking status.
- Generate invoices for completed bookings.
- View payment and invoice information.
- Process refunds through the payment management functionality.

### Payment & Invoice Features
- Stripe Checkout integration.
- Stripe webhook-based payment confirmation.
- Customer payment history.
- Invoice management.
- Payment status tracking.
- Admin refund functionality.

**Note:** Stripe integration has been tested using Stripe Test Mode. Live payments require production Stripe credentials and webhook configuration.

## Technology Stack

| Area | Technologies |
|---|---|
| Frontend | React, TypeScript |
| Build Tool | Vite |
| Styling | Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | PostgreSQL |
| Payment Gateway | Stripe |
| Authentication | Token-based authentication |
| Version Control | Git and GitHub |

## Project Structure

```text
arctic-auto-clinic/
│
├── public/
│
├── src/
│   ├── components/
│   ├── pages/
│   │   ├── CustomerPayments.tsx
│   │   ├── AdminPayments.tsx
│   │   └── ...
│   ├── App.tsx
│   └── main.tsx
│
├── server/
│   ├── migrations/
│   ├── server.js
│   ├── database.sql
│   ├── package.json
│   └── .env.example
│
├── index.html
├── package.json
└── README.md
```

## Prerequisites

Install the following before running the project:

- Node.js (LTS recommended)
- npm
- PostgreSQL
- Git
- Stripe account (for payment testing)

## Installation and Setup

### 1. Clone the Repository

```bash
git clone https://github.com/Abdullatif2002/arctic-auto-clinic.git
cd arctic-auto-clinic
```

### 2. Install Frontend Dependencies

```bash
npm install
```

### 3. Install Backend Dependencies

```bash
cd server
npm install
```

### 4. Configure Environment Variables

Create a `.env` file inside the `server` directory using `.env.example` as a reference.

```bash
cp .env.example .env
```

Configure the required values in your local `.env` file, including:

- PostgreSQL database connection details.
- Authentication secret.
- Stripe publishable key.
- Stripe secret key.
- Stripe webhook signing secret.

Use the exact variable names defined in `server/.env.example`.

**Security:** Never commit `.env` files, Stripe secret keys, database passwords, or other sensitive credentials to GitHub.

### 5. Configure PostgreSQL

Create a PostgreSQL database named:

```sql
CREATE DATABASE arctic_auto_clinic;
```

Initialize the database using the SQL setup file:

```bash
psql -U postgres -d arctic_auto_clinic -f database.sql
```

Apply the database migrations in the correct order. For example, the payment and invoice migration is:

```bash
psql -U postgres -d arctic_auto_clinic -f migrations/007_payment_invoice_management.sql
```

Run the other required migrations before migration 007 if they have not already been applied.

### 6. Start the Backend

From the `server` directory, start the backend using the development script configured in `server/package.json`.

The backend is configured to run on:

```text
http://localhost:5000
```

### 7. Start the Frontend

Open another terminal in the project root:

```bash
npm run dev
```

The frontend development server runs at:

```text
http://localhost:5173
```

## Application Routes

### Public Routes

| Route | Description |
|---|---|
| `/` | Home page |
| `/admin/login` | Administrator login |
| `/customer/login` | Customer login |
| `/customer/register` | Customer registration |

### Customer Routes

| Route | Description |
|---|---|
| `/customer/profile` | Customer profile |
| `/customer/vehicles` | Vehicle management |
| `/customer/bookings` | Booking history and management |
| `/customer/payments` | Payments and invoices |

### Admin Routes

| Route | Description |
|---|---|
| `/admin` | Admin dashboard |
| `/admin/bookings` | Booking management |
| `/admin/services` | Service management |
| `/admin/payments` | Payment and invoice management |

Protected routes require the appropriate authenticated customer or administrator session.

## Stripe Payment Integration

The application integrates Stripe Checkout to support online invoice payments.

### Payment Workflow

1. An administrator completes a booking.
2. An invoice is generated for the completed booking.
3. The customer opens the Payments & Invoices page.
4. The customer selects Pay Now.
5. The application creates a Stripe Checkout session.
6. Stripe processes the test payment.
7. Stripe sends an event to the configured webhook endpoint.
8. The backend verifies the webhook signature and updates the payment status.

### Stripe Webhook

The backend webhook endpoint is:

```text
POST /api/payments/stripe/webhook
```

For local testing, Stripe CLI can forward events to the backend:

```bash
stripe listen --events checkout.session.completed,checkout.session.expired,charge.refunded --forward-to http://localhost:5000/api/payments/stripe/webhook
```

Use the webhook signing secret provided by Stripe CLI in your local environment configuration.

Use Stripe Test Mode credentials when testing payments.

## Production Build

To generate an optimized frontend production build:

```bash
npm run build
```

To preview the production build locally:

```bash
npm run preview
```

## Deployment

The application is intended to be deployed using a production hosting environment.

A possible deployment architecture is:

| Component | Suggested Platform |
|---|---|
| Frontend | Render Static Site |
| Backend API | Render Web Service |
| PostgreSQL | Render PostgreSQL |
| Payment Processing | Stripe |

### Deployment Checklist

- Configure production environment variables.
- Provision a production PostgreSQL database.
- Apply all required database migrations.
- Deploy the Node.js backend.
- Deploy the React frontend.
- Configure the frontend API URL.
- Configure Stripe production credentials.
- Register the production Stripe webhook endpoint.
- Configure the frontend and backend allowed origins.
- Test customer registration and login.
- Test booking creation and management.
- Test invoice generation and payment processing.
- Verify the production payment webhook.

**Important:** Do not use Stripe test credentials for real customer payments. Verify the complete production payment flow before accepting live transactions.

## Security Considerations

- Keep sensitive credentials in environment variables.
- Never commit `.env` files.
- Protect customer and administrator routes.
- Verify Stripe webhook signatures.
- Validate API requests on the backend.
- Use HTTPS in production.
- Apply appropriate database permissions.

## Version Control

The project is maintained using Git and GitHub.

Repository:

https://github.com/Abdullatif2002/arctic-auto-clinic

## Authors

Developed as a collaborative software development project by:

- Abdul Latif Khan
- Ainun Nahar Riya
- Masrur Hasan

## License

This project was developed for educational and project purposes.
