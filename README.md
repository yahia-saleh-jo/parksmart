# ParkSmart: Mall Parking Booking

**Live site:** https://yahia-saleh-jo.github.io/parksmart/

A website where mall visitors book a parking spot in the mall garage before they arrive.

## Features
- Pick a date (up to 30 days ahead), arrival time and duration (opening hours 9:00 to 24:00)
- Live garage map for 3 floors (P1 to P3), 24 spots each, showing free and booked spots for the chosen time
- Special spots: EV charging ⚡, accessible ♿ and family 👪
- Price calculated automatically: 1.00 JOD first hour, 0.50 JOD each extra hour, 5.00 JOD daily cap, +1.50 JOD for EV charging
- Booking form with checks (full name, Jordanian mobile number, plate number)
- Double-booking prevention: two bookings on the same spot can't overlap in time
- Booking ticket with a short code (e.g. `PK-7Q2X`) to show at the gate
- "My bookings": list, find by code, cancel
- Responsive on phone and desktop

## How the code is organized (`app.js`)
`CONFIG -> STORAGE -> LOGIC -> RENDER -> EVENTS`

Built with HTML, CSS and vanilla JavaScript. Bookings are saved in the browser (LocalStorage) so the demo works on GitHub Pages without a server.

## Run locally
Open `index.html` in a browser, or with VS Code's Live Server extension.

## Files
| File | What it does |
|---|---|
| `index.html` | Page structure: time picker, garage map, booking dialog, My bookings |
| `style.css` | Design and phone/desktop layout |
| `app.js` | All the logic: availability, overlap check, pricing, booking, cancel |

Made by [Yahia Saleh](https://yahia-saleh-jo.github.io/portfolio/).
