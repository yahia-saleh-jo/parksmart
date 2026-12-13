# ParkSmart: Mall Parking Booking

**Live site:** https://yahia-saleh-jo.github.io/parksmart/

A website where shoppers book a parking spot at **Orbit Mall** (a fictional mall for this demo) before they arrive.

## Features
- **Mall site plan:** the mall in the middle with 4 garages around it, each showing its free spots live
  - North Garage: underground, 2 levels
  - East Garage: multi-storey, 4 levels
  - South Garage: open-air, 20% cheaper
  - VIP Garage: at the main entrance, VIP only
- **500 spots** drawn level by level with drive lanes
- **VIP spots** (gold): closest to the mall door, wider, valet on request. 3.00 JOD first hour, 1.50 each extra, 15.00 daily cap
- Standard: 1.00 JOD first hour, 0.50 each extra, 5.00 daily cap. EV charging ⚡ +1.50. Accessible ♿ and family 👪 spots next to the lifts
- Pick a date (up to 30 days ahead), arrival time and duration (open 9:00 to 24:00)
- Double-booking prevention: bookings on the same spot can't overlap in time
- Booking ticket with a code (e.g. `PK-7Q2X`), "My bookings" page with search and cancel
- Responsive on phone and desktop

## How the code is organized (`app.js`)
`CONFIG -> STATE -> STORAGE -> LOGIC -> RENDER -> ACTIONS -> EVENTS`

To change the mall name, garages, levels or prices, edit `CONFIG` at the top of `app.js`.

## Files
| File | What it does |
|---|---|
| `index.html` | Page structure: time picker, mall map, garage levels, booking dialog, My bookings |
| `style.css` | Colors, layout of the mall plan, parking levels, phone/desktop layout |
| `app.js` | All the logic: spot types, availability, overlap check, pricing, booking, cancel |

Built with HTML, CSS and vanilla JavaScript. Bookings are saved in the browser (LocalStorage), so it runs on GitHub Pages without a server.

Made by [Yahia Saleh](https://yahia-saleh-jo.github.io/portfolio/).
