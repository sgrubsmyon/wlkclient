# sv

Everything you need to build a Svelte project, powered by [`sv`](https://github.com/sveltejs/cli).

## Creating a project

If you're seeing this, you've probably already done this step. Congrats!

```sh
# create a new project
npx sv create my-app
```

To recreate this project with the same configuration:

```sh
# recreate this project
bun x sv@1.3.0 create --template minimal --types ts --add prettier eslint vitest="usages:unit,component" playwright="demo:yes" --install bun svelte-kit
```

## Adding features

Add features to your project with `sv add`:

```sh
npx sv add
```

For example, to add Tailwind CSS:

```sh
npx sv add tailwindcss
```

## Developing

Once you've created a project and installed dependencies with `npm install` (or `pnpm install` or `yarn`), start a development server:

```sh
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```

## Building

The app is built for the [Bun](https://bun.com/) runtime (`@sveltejs/adapter-bun`):

```sh
bun run build          # runs `bun --bun vite build`, output in ./build
bun run start          # bun ./build, serves on PORT (default 3000)
```

The same server delivers the pages, the `/api` proxy (which attaches the login
token from the cookie) and the assets, so nginx only has to terminate TLS and
forward everything to `127.0.0.1:3000`:

```sh
PORT=3000 HOST=127.0.0.1 ORIGIN=https://wlk.example.lan API_URL=http://127.0.0.1:8000 bun ./build
```

`ORIGIN` must be the public URL of the site; `API_URL` is the address of the
`wlkserver` API. Deployment details, the systemd unit and the nginx config live
in `../deployment/README.md`.
