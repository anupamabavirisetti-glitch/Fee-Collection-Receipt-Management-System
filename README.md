# Fee Collection and Receipt Management System

A responsive academic mini-project for managing student fee records, fee assignments, payments, receipts, and reports.

## Technology
- Frontend: HTML, CSS, JavaScript
- Backend: Node.js and Express
- Database: MySQL
- Session authentication: express-session

## Features
- Admin and cashier login roles
- Dashboard with collected fees, pending fees, student count, and transactions
- Student registration, search, and deletion (admin)
- Fee structure creation (admin)
- Assign fee structures to students (admin)
- Record payments using Cash, UPI, Card, or Cheque
- Pending-balance validation
- Unique receipt numbers and printable receipts
- Payment history and monthly/payment-mode reports

## Requirements
Install Node.js (LTS) and MySQL, or XAMPP with its MySQL/MariaDB service.

## Setup
1. Extract the project ZIP.
2. Open a terminal in this project folder.
3. Run `npm install`.
4. Start MySQL in XAMPP, or start your MySQL server.
5. Open phpMyAdmin at `http://localhost/phpmyadmin` or MySQL Workbench.
6. Import/execute `database.sql`. This creates the `fee_management` database and tables.
7. Copy `.env.example` to a new file named `.env`.
8. Update `DB_HOST`, `DB_USER`, and `DB_PASSWORD` in `.env` if your MySQL settings differ.
9. Run `npm start`.
10. Open `http://localhost:3000`.

On Windows PowerShell, if `npm` is blocked by execution policy, use `npm.cmd install` and `npm.cmd start`.

## Demo login
- Admin: `admin` / `Admin@123`
- Cashier: `cashier` / `Cashier@123`

Demo users are created automatically on first server start if the `users` table is empty.

## Important notes
- This project records payment modes for demonstration. It does not connect to a real bank, UPI app, or payment gateway.
- Do not upload your `.env` file or real database passwords to a public GitHub repository.
- Change the session secret and demo passwords before any real deployment.
- This is an educational demonstration, not a production-ready financial system.
