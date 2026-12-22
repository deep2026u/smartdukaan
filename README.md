# SmartDukaan

Billing, stock and Udhaar (credit) software for Indian kirana shops. It keeps working without internet and syncs when the connection returns.

| Folder | What it is | Built with |
| --- | --- | --- |
| [backend/](backend) | API and database | Node, Express, MongoDB |
| [frontend/](frontend) | Web app for owners, cashiers and the platform admin | React, Vite, Dexie (browser database) |
| [mobile/](mobile) | Android/iOS app | Expo, SQLite |

## Documentation

- [User guide](docs/USER_GUIDE.md): for shop owners, cashiers and the platform admin
- [Technical guide](docs/TECHNICAL.md): how it works, API, offline sync, edge cases
- [Going live](docs/GO_LIVE.md): deployment checklist, known limits, troubleshooting

## Run it on your computer

You need Node 20.19 or newer and MongoDB (local or Atlas).

**1. Backend** (http://localhost:5000)

```bash
cd backend
npm install
cp .env.example .env      # then fill in the values
npm run dev
```

**2. Web app** (http://localhost:5173)

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

**3. Mobile app**

```bash
cd mobile
npm install
npx expo start
```

The mobile app talks to the production API unless `EXPO_PUBLIC_API_URL` is set, for example to `http://<your computer's network IP>:5000/api`.

**4. Platform admin account.** Set `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` in `backend/.env`, run `npm run seed:admin` in `backend/`, then sign in at `/super-admin/login`.

## Checks

```bash
cd backend  && npm test       # uses mongodb://127.0.0.1:27017/smartdukaan_test
cd frontend && npm run lint && npm run build
cd mobile   && npx expo export --platform android
```

The backend tests erase their database, so they only accept a local one whose name ends in `_test`. Set `TEST_MONGO_URI` to use another one.
