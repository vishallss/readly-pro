# Readly Pro for Render

1. Create a free Atlas cluster at https://www.mongodb.com/docs/atlas/tutorial/deploy-free-tier-cluster/ and a database user with readWrite on the readly database. Choose Connect > Drivers > Node.js. Copy the connection string and replace the password placeholder with the URL-encoded database password. Keep the URI private.
2. Extract the ZIP. Push its contents to a new GitHub repository with render.yaml and package.json at the root. Never upload the old repository, users.json or a real .env file.
3. In Render select New > Blueprint and connect this repository. Confirm the free plan. Enter the connection string as MONGODB_URI. The blueprint generates SESSION_SECRET automatically. Leave OPENAI_API_KEY unset for free use.
4. Once the service exists, open its Connect > Outbound tab. Add each listed outbound IP range to Atlas Network Access > IP Access List. If the first deployment failed while waiting for access, use Manual Deploy > Deploy latest commit. Check the logs if necessary. See https://render.com/docs/outbound-ip-addresses .
5. Visit the HTTPS service URL and create an account. The /healthz endpoint returns ok after startup. Free services may sleep when idle. See https://render.com/docs/free .

## Data

Accounts and sessions live in MongoDB in readly.users and readly.sessions. Local accounts are excluded. PDFs, notes, progress and links stay in the browser for each account and site. Upload PDFs again on the deployed site. Use separate browser profiles on shared computers because browser storage is accessible to anyone controlling the profile. This is a hobby deployment with open registration.

## Local testing

Use Node 24. Run npm ci then npm run build. Copy server/.env.example to server/.env, set MONGODB_URI and generate a secret using node -p "require('crypto').randomBytes(32).toString('hex')". Set SESSION_SECRET to that result. Run npm start and open http://localhost:3001. Leave NODE_ENV unset locally for HTTP.
