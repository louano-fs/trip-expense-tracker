# API

Endpoints of the back end (`app/api`). Kept up to date as features are built. Paths are relative to the API origin. Bodies are JSON.

Source of the rules: `docs/specs/features/F1-registration-and-login.md` (F1.R1 to F1.R10).

## Auth (F1)

### POST /api/register
Creates an account, logs the new user in and starts a session (F1.R1, F1.R4, F1.R5).

Request: `{ "email": string, "password": string }`

| Status | When | Body |
|---|---|---|
| 201 | Account created | `{ "user": { "id": number, "email": string } }` and a session cookie |
| 400 | Email empty, invalid or over 254 characters; password under 15 or over 128 characters; password on the blocklist | `{ "error": string, "field": "email" \| "password" }` and no cookie |
| 409 | Email already has an account | `{ "error": string, "field": "email" }` and no cookie |

### POST /api/login
Logs in and starts a session (F1.R6, F1.R13).

Request: `{ "email": string, "password": string }`

| Status | When | Body |
|---|---|---|
| 200 | Correct email and password | `{ "user": { "id": number, "email": string } }` and a session cookie |
| 401 | Wrong email or wrong password (one message for both) | `{ "error": "Email or password is incorrect." }` and no cookie |
| 429 | Too many failed attempts; a wait applies | `{ "error": string }` with `Retry-After` in seconds, and no cookie |

### POST /api/logout
Ends the session in this browser only (F1.R8). Always clears the session cookie, even when there is no session.

Request: none.

| Status | When | Body |
|---|---|---|
| 204 | Always | No body, and a cookie that clears the session |

### Session cookie
Set by register and login (F1.R7):
- Name `__Host-sid`. Value is the opaque session ID only.
- Attributes: `HttpOnly; Secure; SameSite=Lax; Path=/`, `Max-Age` 30 days (2592000 seconds), and `Expires` set to the session expiry.
- `Secure` follows config (`cookieSecure`). Only the test-only override `TEST_ALLOW_INSECURE_COOKIES=true` turns it off.
- The server checks the session expiry on every request. The cookie's own expiry is not trusted alone.

## Trips (F2)

Every trip endpoint needs a live session (F1.R10). Each trip is owned by the user who created it, and a user only ever sees or changes their own trips (F2.R11). Trip names are trimmed and must be 1 to 100 characters (F2.R2). `createdAt` is UTC, ISO 8601. No trip response includes `owner_id` or any data about another user (F2.AC13).

### Logged-out trip requests (F1.R10, F2.AC9)
Every trip endpoint, called with no cookie or an expired session, returns the same `401` with no trip data.

| Status | When | Body |
|---|---|---|
| 401 | No session cookie, or the cookie is not the session cookie | `{ "error": "Unauthorized" }`, with no `reason` key |
| 401 | A session cookie was sent, but no live session matched (unknown, or 30 days reached) | `{ "error": "Unauthorized", "reason": "expired" }` |

`reason` is only ever `"expired"`, and only on a 401 (F1.R7, F1.AC23). The web app uses it to show the expired notice on the Log in screen. The 401 body never contains trip data (F1.AC10).

### GET /api/trips
The logged-in user's trips, newest first (by creation time, then ID). All of them, with no paging (F2.R5).

| Status | When | Body |
|---|---|---|
| 200 | Live session | `{ "trips": [{ "id": number, "name": string, "createdAt": string }] }`; an empty array when the user has no trips |
| 401 | Logged out (see above) | as above |

### POST /api/trips
Creates a trip owned by the logged-in user (F2.R1, F2.R2, F2.R3).

Request: `{ "name": string }`

| Status | When | Body |
|---|---|---|
| 201 | Name is valid after trimming | `{ "trip": { "id": number, "name": string, "createdAt": string } }` |
| 400 | Name is empty or only spaces, or over 100 characters | `{ "field": "name", "message": string }`; no trip is created |
| 401 | Logged out (see above) | as above |

The `message` is `"Enter a trip name."` for an empty name and `"Trip name must be 100 characters or fewer."` for a long one. A missing or non-text `name` is treated as empty.

### GET /api/trips/:id
One trip the logged-in user owns (F2.R11).

| Status | When | Body |
|---|---|---|
| 200 | Trip exists and the user owns it | `{ "trip": { "id": number, "name": string, "createdAt": string } }` |
| 401 | Logged out (see above) | as above |
| 404 | Trip does not exist, was deleted, or belongs to another user | `{ "error": "Trip not found" }` (the same body in every case) |

### DELETE /api/trips/:id
Deletes a trip the logged-in user owns, with everything in it (people, expenses and payments), in one transaction (F2.R8, F2.R9, F2.R11). The web app asks the user to confirm first (F2.R8).

Request: none.

| Status | When | Body |
|---|---|---|
| 204 | Trip exists and the user owns it; it and its contents are deleted | No body |
| 401 | Logged out (see above) | as above |
| 404 | Trip does not exist, was already deleted, or belongs to another user; nothing changes | `{ "error": "Trip not found" }` (the same body in every case) |

An ID that is not a positive whole number is treated as a missing trip and gets the same `404`.

## People (F3)

Every people endpoint needs a live session (F1.R10) and works on one trip the logged-in user owns (F3.R8). A trip that is missing, belongs to another user, or a person ID that is not on that trip gets the same `404` with no trip or person data. A person's name is trimmed and must be 1 to 100 characters (F3.R2), and names are unique within a trip ignoring letter case (F3.R3). Responses contain only each person's `id` and `name`, with no `owner_id` and no data about other users (F3.R11, F3.AC12).

### Logged-out people requests (F1.R10, F3.AC10)
Every people endpoint, called with no cookie or an expired session, returns the same `401` as the trip endpoints (see "Logged-out trip requests" above). The 401 body never contains people data.

### GET /api/trips/:id/people
The trip's people, in the order they were added (F3.R4).

| Status | When | Body |
|---|---|---|
| 200 | Trip exists and the user owns it | `{ "people": [{ "id": number, "name": string }] }`; an empty array when there are none |
| 401 | Logged out (see above) | as above |
| 404 | Trip does not exist or belongs to another user | `{ "error": "Not found" }` (the same body in every case) |

### POST /api/trips/:id/people
Adds a person to a trip the user owns (F3.R1, F3.R2, F3.R3).

Request: `{ "name": string }`

| Status | When | Body |
|---|---|---|
| 201 | Name is valid after trimming and not already on this trip | `{ "person": { "id": number, "name": string } }` |
| 400 | Name is empty or only spaces, or over 100 characters | `{ "field": "name", "message": string }`; no person is added |
| 401 | Logged out (see above) | as above |
| 404 | Trip does not exist or belongs to another user | `{ "error": "Not found" }`; no person is added |
| 409 | A person with the same name (ignoring letter case) is already on this trip | `{ "field": "name", "message": "Someone with this name is already on this trip." }`; no person is added |

The `message` for a 400 is `"Enter a name."` for an empty name and `"Name must be 100 characters or fewer."` for a long one. A missing or non-text `name` is treated as empty.

### DELETE /api/trips/:id/people/:personId
Removes a person from a trip the user owns (F3.R5, F3.R6, F3.R8). The web app asks the user to confirm first (F3.R5). The in-use check and the delete run in one transaction, so nothing changes between them (F3.R6).

Request: none.

| Status | When | Body |
|---|---|---|
| 204 | Trip and person exist, the user owns the trip, and the person is not in use; the person is removed | No body |
| 401 | Logged out (see above) | as above |
| 404 | Trip or person does not exist, the trip belongs to another user, or the person is not on this trip; nothing changes | `{ "error": "Not found" }` (the same body in every case) |
| 409 | Person is in an expense or payment; nothing changes (F3.R6, F3.R7) | `{ "error": "This person is in an expense or payment, so they can't be removed." }` |

Until the expense and payment features exist, no person is in use, so every removal returns `204` (F3.R7).

## Expenses (F4)

Every expense endpoint needs a live session (F1.R10) and works on one trip the logged-in user owns (F4.R13). A trip that is missing or belongs to another user, and an expense ID that is not on that trip, get the same `404` with no data. Amounts are whole cents (integers), and the amount is typed as a decimal string in the request (F4.R3). Responses contain no `owner_id` and no data about other users (F4.R14, F4.AC17). There is no endpoint to edit an expense; an expense is changed only by deleting it (F4.R16).

### Logged-out expense requests (F1.R10, F4.AC15)
Every expense endpoint, called with no cookie or an expired session, returns the same `401` as the trip endpoints (see "Logged-out trip requests" above). The 401 body never contains expense data.

### Expense shape
Each expense in a response is:
`{ "id": number, "description": string, "amountCents": number, "payer": { "id": number, "name": string }, "participants": [{ "id": number, "name": string, "shareCents": number }], "createdAt": string }`

`createdAt` is UTC, ISO 8601. The shares add up to `amountCents` (F4.R7).

### GET /api/trips/:id/expenses
The trip's expenses, newest first (F4.R9).

| Status | When | Body |
|---|---|---|
| 200 | Trip exists and the user owns it | `{ "expenses": [expense] }`; an empty array when there are none |
| 401 | Logged out (see above) | as above |
| 404 | Trip does not exist or belongs to another user | `{ "error": "Not found" }` (the same body in every case) |

### POST /api/trips/:id/expenses
Adds an expense to a trip the user owns (F4.R1, F4.R8, F4.R13).

Request: `{ "description": string, "amount": string, "payerId": number, "participantIds": [number] }`. `amount` is the typed decimal, for example `"12"`, `"12.5"` or `"12.50"`. The payer and every participant must be people on this trip, and at least one participant is needed (F4.R5).

| Status | When | Body |
|---|---|---|
| 201 | Every field is valid and the payer and participants are on the trip | `{ "expense": expense }` |
| 400 | Description, amount, payer or participants invalid, or a payer or participant not on this trip | `{ "field": "description" \| "amount" \| "payerId" \| "participantIds", "message": string }`; no expense is saved |
| 401 | Logged out (see above) | as above |
| 404 | Trip does not exist or belongs to another user | `{ "error": "Not found" }`; no expense is saved |

A field that is missing or of the wrong type (for example a `payerId` that is not a whole number, or a `participantIds` list with a non-number in it) is treated as empty, so the `400` names that field with the same message as an empty value. The messages are the ones in the F4 feature spec ("States & errors").

### DELETE /api/trips/:id/expenses/:expenseId
Deletes an expense on a trip the user owns, with its shares, in one transaction (F4.R10, F4.R13). The web app asks the user to confirm first (F4.R10).

Request: none.

| Status | When | Body |
|---|---|---|
| 204 | Trip and expense exist, the user owns the trip, and the expense is on that trip; the expense and its shares are removed | No body |
| 401 | Logged out (see above) | as above |
| 404 | Trip or expense does not exist, the trip belongs to another user, or the expense is not on this trip; nothing changes | `{ "error": "Not found" }` (the same body in every case) |

## Balances (F5)

The balance endpoint needs a live session (F1.R10) and works on one trip the logged-in user owns (F5.R6). Balances are calculated from the trip's people and expenses on each read; nothing is stored (F5.R7). Amounts are whole cents (integers). Responses contain no `owner_id` and no data about other users (F5.R11, F5.AC11). There is no endpoint that writes balances.

### Logged-out balance requests (F1.R10, F5.AC10)
Called with no cookie or an expired session, the endpoint returns the same `401` as the trip endpoints (see "Logged-out trip requests" above). The 401 body never contains balance data.

### GET /api/trips/:id/balances
The balances of the trip, in the order people were added (F5.R5). `balanceCents` is negative when the person owes (F5.R2). `totalCents` is always `0` (F5.R4). `expenseCount` is the number of expenses on the trip (F5.AC8); it is `0` when there are none.

Request: none.

| Status | When | Body |
|---|---|---|
| 200 | Trip exists and the user owns it | `{ "balances": [{ "person": { "id": number, "name": string }, "balanceCents": number }], "totalCents": 0, "expenseCount": number }`; `balances` is an empty array when the trip has no people |
| 401 | Logged out (see above) | as above |
| 404 | Trip does not exist or belongs to another user | `{ "error": "Not found" }` (the same body in every case) |

A balance total that is not zero is never returned; the request gets the generic `500` below and the error is logged with the trip ID and the total only (F5.R4).

## Settle-up (F6)

Every settle-up endpoint needs a live session (F1.R10) and works on one trip the logged-in user owns (F6.R11). A trip that is missing or belongs to another user, and a payment ID that is not on that trip, get the same `404` with no data. Amounts are whole cents (integers). Responses contain no `owner_id` and no data about other users (F6.R14, F6.AC13). Suggested payments are calculated on each read from the trip's people, expenses and payments; nothing about suggestions is stored (F6.R1, F6.R7).

### Logged-out settle-up requests (F1.R10, F6.AC11)
Every settle-up endpoint, called with no cookie or an expired session, returns the same `401` as the trip endpoints (see "Logged-out trip requests" above). The 401 body never contains settle-up data.

### GET /api/trips/:id/settle-up
The suggested payments and the recorded payments of the trip (F6.R1, F6.R8). `suggested` lists who should pay whom and how much; `payments` is newest first, ties by ID. Each `amountCents` is a whole number of cents.

Request: none.

| Status | When | Body |
|---|---|---|
| 200 | Trip exists and the user owns it | `{ "suggested": [{ "payer": { "id": number, "name": string }, "receiver": { "id": number, "name": string }, "amountCents": number }], "payments": [{ "id": number, "payer": { "id": number, "name": string }, "receiver": { "id": number, "name": string }, "amountCents": number, "createdAt": string }] }`; each list is an empty array when there are none |
| 401 | Logged out (see above) | as above |
| 404 | Trip does not exist or belongs to another user | `{ "error": "Not found" }` (the same body in every case) |

### POST /api/trips/:id/payments
Records a suggested payment as paid, for its full amount (F6.R4, F6.R5, F6.R6). The request must match a suggestion from the current list. The payer and receiver must be people on this trip, and they must be different people. The payment is saved with its time from the server clock, in UTC.

Request: `{ "payerId": number, "receiverId": number, "amountCents": number }`

| Status | When | Body |
|---|---|---|
| 201 | The payer and receiver are on the trip and the request matches a current suggestion | `{ "payment": { "id": number, "payer": { "id": number, "name": string }, "receiver": { "id": number, "name": string }, "amountCents": number, "createdAt": string } }` |
| 400 | A payer or receiver ID is missing or invalid, the payer and receiver are the same person, or the amount is not a whole number of cents above zero | `{ "field": "payerId" \| "receiverId" \| "amountCents", "message": string }`; no payment is saved |
| 400 | A payer or receiver is not a person on this trip | `{ "error": "One of these people is no longer on this trip. Check the list and try again." }`; no payment is saved |
| 401 | Logged out (see above) | as above |
| 404 | Trip does not exist or belongs to another user | `{ "error": "Not found" }`; no payment is saved |
| 409 | The suggestion no longer matches the current balances (for example after an expense changed in another tab) | `{ "error": "The suggestions changed. Check the list and try again." }`; no payment is saved |

The `message` for a `400` on input is one of the F6 spec messages ("Choose who paid.", "Choose who received the payment.", "The payer and receiver must be different people.", "Amount must be more than zero.", "Amount must be a whole number of cents."). A missing or non-number value is treated as invalid for that field.

### DELETE /api/trips/:id/payments/:paymentId
Deletes one recorded payment on a trip the user owns (F6.R9). Deleting a payment frees the people in it for removal (F6.R10).

Request: none.

| Status | When | Body |
|---|---|---|
| 204 | Trip and payment exist, the user owns the trip, and the payment is on that trip; the payment is removed | No body |
| 401 | Logged out (see above) | as above |
| 404 | Trip or payment does not exist, the trip belongs to another user, or the payment is not on this trip; nothing changes | `{ "error": "Not found" }` (the same body in every case) |

## Errors

Unexpected failures return `500` with `{ "error": "Something went wrong. Please try again." }`. The request body and cookies are never logged.

## Responses never contain
`password` or `password_hash` fields, and no session token outside the `Set-Cookie` header (F1.AC12).
