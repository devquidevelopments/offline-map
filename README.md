# Offline map

A web app that shows a map of where you are, and still shows it when you lose your connection. It started as my final year project for BSc Computer Science at Royal Holloway.

![The app showing Westminster after being reloaded with no connection](docs/screenshot.png)

The screenshot was taken after turning off the connection and reloading the page.

## What it does

- Shows your live location, with a circle for how accurate it is
- Saves each part of the map you look at, so you can see it again offline
- Lets you search for a place (this needs a connection)
- Can be installed from the browser like an app

## Run it

You need [Node.js](https://nodejs.org/) 20 or newer.

```
npm install
node app.js
```

Then open http://localhost:3000 and allow access to your location.

To see it work offline, load the map, turn off your connection and reload the page. Only places and zoom levels you have already looked at will appear.

The map images come from [Thunderforest](https://www.thunderforest.com/). The free plan has a monthly limit, so if you copy this project, please get your own key and put it in `THUNDERFOREST_API_KEY` in `public/home.html`.

## How it works offline

Two parts of the browser do the work:

- **A service worker** (`public/sw.js`) keeps a copy of the page, its scripts and Leaflet. When a request fails because there is no connection, it answers with that copy.
- **IndexedDB**, a database inside the browser, holds the map images. For each square of the map, the app looks there first. If the image isn't saved, it downloads it, shows it and saves it for next time.

I used IndexedDB instead of a database such as PostgreSQL because a database on a server can't be reached without a connection.

## Built with

- JavaScript, HTML and CSS
- [Leaflet](https://leafletjs.com/) for the map, with the [Leaflet Control Geocoder](https://github.com/perliedman/leaflet-control-geocoder) plugin for search
- Node.js and Express to serve the files

## Tests

```
npx playwright install chromium
npm test
```

The tests open the app in a real browser with made-up map images. They check that the map still appears after going offline and reloading, that location updates only move the marker, that the map waits for the database, and that failed images aren't saved.

## Limits

- The map is made of ready-made images, so areas you haven't looked at stay blank offline.
- Saved images are never refreshed or deleted, so they can become out of date and take up more space over time.

## Credits

Maps © [Thunderforest](https://www.thunderforest.com), data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
