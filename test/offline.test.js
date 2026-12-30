// Loads an area, goes offline, reloads, and checks that the map still appears.
// Map images are faked, so this needs no API key and uses no quota.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { chromium } = require('playwright');

const LEAFLET = path.join(__dirname, '../node_modules/leaflet/dist');
const LEEDS = { latitude: 53.8008, longitude: -1.5491, accuracy: 30 };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// The search and routing add-ons aren't in node_modules, and this test doesn't use them
const GEOCODER_STUB = `L.Control.geocoder = () => {
    const control = new L.Control();
    control.onAdd = () => document.createElement('div');
    control.on = () => control;
    return control;
};`;

let server, browser, url;

before(async () => {
    const app = express();
    app.use(express.static(path.join(__dirname, '../public')));
    app.get('/', (req, res) => res.sendFile(path.join(__dirname, '../public/home.html')));
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    url = `http://localhost:${server.address().port}/`;
    browser = await chromium.launch();
});

after(async () => {
    await browser?.close();
    server?.close();
});

async function openApp() {
    const context = await browser.newContext({ permissions: ['geolocation'], geolocation: LEEDS });
    const state = { offline: false, tileStatus: 200, tileRequests: 0, errors: [] };

    await context.route('**/*', (route) => {
        const { hostname, pathname } = new URL(route.request().url());
        if (state.offline) return route.abort('internetdisconnected');
        if (hostname === 'localhost') return route.continue();

        const headers = { 'access-control-allow-origin': '*' };
        if (hostname === 'tile.thunderforest.com') {
            state.tileRequests++;
            return route.fulfill({ status: state.tileStatus, headers, contentType: 'image/png', body: PNG });
        }
        const contentType = pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
        const file = path.join(LEAFLET, path.basename(pathname));
        const body = fs.existsSync(file) ? fs.readFileSync(file) : pathname.endsWith('Control.Geocoder.js') ? GEOCODER_STUB : '';
        return route.fulfill({ headers, contentType, body });
    });

    const page = await context.newPage();
    page.on('pageerror', (err) => state.errors.push(err.message));
    page.on('dialog', (dialog) => { state.errors.push(dialog.message()); dialog.dismiss(); });
    return { context, page, state };
}

const shownTiles = (page) => page.locator('.leaflet-tile-loaded').evaluateAll(
    (tiles) => tiles.filter((tile) => tile.naturalWidth > 0).length);

async function waitForMap(page) {
    await page.waitForFunction(() => {
        const tiles = [...document.querySelectorAll('.leaflet-tile')];
        return tiles.length > 0 && tiles.every((tile) => tile.naturalWidth > 0);
    }, null, { timeout: 10000 });
}

const savedTiles = (page) => page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('mapTiles');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
        const count = open.result.transaction('tiles').objectStore('tiles').count();
        count.onsuccess = () => { open.result.close(); resolve(count.result); };
    };
}));

test('the map still appears after going offline and reloading', async () => {
    const { context, page, state } = await openApp();
    await page.goto(url);
    await waitForMap(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    const shownOnline = await shownTiles(page);
    assert.ok(await savedTiles(page) >= shownOnline);

    state.offline = true;
    await context.setOffline(true);
    await context.setGeolocation(null); // no location while offline
    await page.reload();
    await waitForMap(page);

    assert.strictEqual(await shownTiles(page), shownOnline);
    assert.deepStrictEqual(state.errors, []);
    await context.close();
});

test('location updates move the marker without adding layers or moving the map', async () => {
    const { context, page, state } = await openApp();
    await page.goto(url);
    await waitForMap(page);
    const read = () => page.evaluate(() => {
        let layers = 0;
        map.eachLayer(() => layers++);
        return { layers, centre: map.getCenter(), marker: user.getLatLng().lat };
    });
    const first = await read();

    for (const step of [1, 2, 3]) {
        const latitude = LEEDS.latitude + step * 0.0001;
        await context.setGeolocation({ ...LEEDS, latitude });
        await page.waitForFunction((lat) => user.getLatLng().lat === lat, latitude);
    }

    const last = await read();
    assert.strictEqual(last.layers, first.layers);
    assert.deepStrictEqual(last.centre, first.centre);
    assert.notStrictEqual(last.marker, first.marker);
    assert.deepStrictEqual(state.errors, []);
    await context.close();
});

test('the map starts when the location arrives before the database opens', async () => {
    const { context, page, state } = await openApp();
    await page.addInitScript(() => {
        const open = indexedDB.open.bind(indexedDB);
        indexedDB.open = (...args) => {
            const request = open(...args);
            let handler;
            Object.defineProperty(request, 'onsuccess', { set: (fn) => { handler = fn; } });
            request.addEventListener('success', (event) => setTimeout(() => handler(event), 1000));
            return request;
        };
    });
    await page.goto(url);
    await waitForMap(page);
    assert.deepStrictEqual(state.errors, []);
    await context.close();
});

test('failed map images are not saved', async () => {
    const { context, page, state } = await openApp();
    state.tileStatus = 401;
    await page.goto(url);
    await page.waitForFunction(() => typeof user !== 'undefined' && user);
    await page.waitForTimeout(500);
    assert.ok(state.tileRequests > 0);
    assert.strictEqual(await savedTiles(page), 0);
    await context.close();
});
