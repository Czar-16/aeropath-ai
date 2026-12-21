# AeroPath AI portfolio

## Short description

An interactive 3D route-planning studio. Edit obstacles and flight constraints, compare validated routes, and inspect A* search and mathematical infeasibility proofs.

## Project description

AeroPath AI turns a TypeScript navigation engine into a browser studio for testing routes through editable 3D spaces. It searches for waypoint paths, measures continuous clearance from obstacle boxes, and ranks distinct routes by length or clearance. A live inspector shows actual expanded nodes and the closest points that determine clearance. When a wall proves a crossing is impossible, the viewport shows the separating plane.

Manual mode runs in a browser worker without provider credentials. Optional AI mode interprets natural language with native tools on the server and sends validated scene changes to the same engine. Visitors can try six original scenes, edit endpoints and obstacles, and save or share work as JSON.

## Project details

- **Role** Design and full-stack engineering
- **Stack** TypeScript, Next.js App Router, React Three Fiber, Three.js, Drei, Zustand, Zod, Tailwind CSS, Motion, Vitest, and Playwright
- **Repository** [Czar-16/aeropath-ai](https://github.com/Czar-16/aeropath-ai)
- **Social preview** The application renders a 1200 × 630 Open Graph and Twitter image using the planner’s Central Obstacle routes.

## Studio captures

### Desktop studio

Central Obstacle shows three validated routes through the same scene, with length and minimum clearance for each route.

![Desktop Navigation Studio with the Central Obstacle scene, three ranked routes, and the inspector](screenshots/studio-desktop.png)

### Mobile studio

The mobile viewport keeps playback and route generation within reach. Scene editing, rankings, and analysis have their own panels.

![Mobile Navigation Studio with a 3D route preview and viewport, scene, routes, and inspector controls](screenshots/studio-mobile.png)

### Separating-wall proof

Impossible Crossing proves that the start and goal lie on opposite sides of a blocked cross-section. The studio shows the separating plane and reports zero search attempts.

![Impossible Crossing showing the separating plane and proof evidence](screenshots/infeasibility-proof.png)
