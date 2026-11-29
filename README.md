# Waymark

Waymark is a small walking-route planner I built for a Hack Club YSWS project. The idea is pretty simple: tell it where you are and where you wanna  go, then compare a few ways(fastest, slowest or alternative!) to make the walk.

Most map apps put the fastest route front and center. Waymark still shows route time and distance, but it also tries(Try doesnt always mean perfect!) to find an alternative that prefers mapped living streets. It’s a different way to think about getting around on foot—not a promise that a route will be quiet or safe.

The app is built with Next.js, React, TypeScript, and MapLibre GL. It uses public mapping and routing services, so there’s a fair bit happening behind the scenes for what looks like a straightforward map.

## Taking a walk with Waymark

Here’s the usual flow:

1. **Choose a starting point.** Use your device’s location or search for a city, street, or address. Location access is optional; you can enter a place instead.
2. **Pick a destination.** Search for a place by name, or use one of the nearby categories: parks, shops, cafes, and offices.
3. **Choose a route.** Waymark requests pedestrian routes and shows the available options with their estimated walking time and distance. Select an option to see it highlighted on the map.
4. **Check the map and go.** The map shows your start, destination, and selected route so you can get a feel for the walk.

For nearby categories, Waymark searches OpenStreetMap data within about 5 km of the starting point and displays nearby matches. For routes, it asks Valhalla for a main route and alternatives, then makes a separate request that prefers mapped living streets.

## About the “quieter” route

The living-streets option is an estimate based on map data. It prefers streets mapped as living streets; it does **not** check live traffic, noise levels, lighting, sidewalk conditions, or personal safety. A route may take longer, and it may not be available for every pair of places.

I’d rather be clear about that limitation than make the route sound more certain than the data allows.

## Run it locally

You’ll need Node.js and npm installed.

```bash
npm install
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).

To check that a production build compiles:

```bash
npm run build
```

## Map labels (optional)

The map uses Esri World Imagery by default. Street labels can be added on top using MapTiler Streets v2.

1. Create a MapTiler API key. 
2. Add it to a `.env.local` file in the project root:

   ```text
   NEXT_PUBLIC_MAPTILER_KEY=your_maptiler_key
   ```

3. Restart the dev server.

The key is included in browser requests, so restrict it to your app’s allowed domains in MapTiler. Keep `.env.local` out of git; it shouldn’t be committed.

Without a MapTiler key, the app still uses Esri imagery, but street names may not be available.

## What powers the map

- **MapLibre GL** renders the interactive map.
- **Esri World Imagery** provides the satellite imagery.
- **MapTiler Streets v2** optionally provides street labels.
- **Nominatim** handles place search and reverse geocoding (turning device coordinates into a readable place name).
- **OpenStreetMap data through Overpass API** supplies nearby parks, shops, cafes, and offices.
- **Valhalla** calculates pedestrian routes, route alternatives, walking times, and distances.

These are external services, not data hosted by Waymark. Place searches, nearby searches, and route requests send the relevant query or coordinates to those providers. Waymark currently does not save your selected locations or walk history.

The public Nominatim, Overpass, and Valhalla endpoints have their own usage policies and capacity limits. They’re handy for a project and a demo, but a larger deployment may need a hosted provider or service of its own.

## A few current limitations

- The quality of search results and routes depends hevvily on the map data available for an area.(`OverPass.ts`)
- Street labels require an optional MapTiler key.
- Nearby results and route calculations depend on public services being available.
- The “quieter” route is based on mapped street type, not live conditions.
- Walk history and accounts aren’t part of the app right now.

This is a work in progress, so some parts may change as I keep building and testing it.
