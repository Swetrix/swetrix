# Contributing
We are happy for anyone to contribute to Swetrix. This file will contain instrucitons on how to set up a development environment, find a task, and submit a pull request.

## Setting up a development environment
Use Node.js 26 LTS (26.15.1 or later in the 26.x series). If you use nvm, run `nvm install` from the repository root to select the version in `.nvmrc`.

The easiest way to get started with Swetrix API is by using [Docker](https://docs.docker.com/get-docker/) and use it to run all the databases and other dependencies.

### 1. Fork and clone the repository
To easily open pull requests you should fork the repository. You can do this by clicking the "Fork" button in the top right corner of the repository page.

After you have forked the repository you can clone it to your local machine. You can do this by clicking the "Code" button and copying the URL. Then run the following command in your terminal:
```bash
git clone git@github.com:[YOUR_USERNAME]/swetrix.git
cd swetrix/backend
```

### 2. Install dependencies
To install the dependencies you need to run the following command from the `backend` directory:
```bash
npm install --legacy-peer-deps
```

### 3. Set up environment variables
Copy `backend/.env.example` to `backend/.env`. When using `docker-compose-dev.yml`, update `CLICKHOUSE_PORT=8124` and `REDIS_PORT=6378` to match the published host ports.

### 4. Start the Docker container containing the databases
To start the Docker container containing the databases you need to run the following command from the `backend` directory:
```bash
docker-compose -f ./docker-compose-dev.yml up -d
```

### 5. Initialise the Clickhouse database & related tables
To set up the analytics database and initialise the tables, you should run a script called `initialise_database.js` which is located in the `migrations/clickhouse` directory.
```bash
node migrations/clickhouse/initialise_database.js
```

Note: The cloud API runs with TypeORM `synchronize: false`, so the fresh MySQL `analytics` database starts without tables. Incremental SQL migrations live under `backend/migrations/mysql/`, though this repository does not include a standalone bootstrap script for a fresh MySQL schema.

### 6. Start the API
From the `backend` directory, start the cloud API:
```bash
npm run start:dev
```

### 7. Start the frontend
In a second terminal, start from the repository root. The frontend lives in the same checkout:
```bash
cd web
npm install
cp .env.example .env
```
Configure the API variable in `.env` for the command you run: `npm run dev` reads `API_URL`, whereas `npm run dev:staging` reads `API_STAGING_URL` (changing `API_URL` alone does not configure `npm run dev:staging`). Then run `npm run dev` or `npm run dev:staging` from `web`.

### 8. Creating a Swetrix account for development

Because `npm run start:dev` starts the cloud API, calling [Swagger Documentation - AuthController-Register](http://localhost:5005/api#/Auth/AuthController_register) creates the user, sends a signup email without verification parameters, and returns JWT tokens directly. It does not emit a verification token for `AuthController_verifyEmail`.

## Finding a task
You can find a list of all the tasks in our [roadmap](https://github.com/orgs/Swetrix/projects/2) (here's a [link](https://github.com/Swetrix/roadmap/issues) to the same page but as 'Issues' page).

If you want to create a new feature which is not in the roadmap - we support it, but you should discuss it with the team first.

## Git branch management
At Swetrix, each feature or improvement is developed in a separate branch and then submitted as a pull request. The branch name should start with one of the following:
- `fix/` - for bug fixes
- `improvement/` - for improvements to existing features
- `feature/` - for new features

## Submitting a pull request
When you are done with your task you should submit a pull request. Pull request name should start with one of the following:
- `(fix)` - for bug fixes
- `(improvement)` - for improvements to existing features
- `(feature)` - for new features

## Issues
If you run into a problem when deploying or developing something for Swetrix, feel free to open an issue on the [Issues tab](https://github.com/Swetrix/swetrix-api/issues).
