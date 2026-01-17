# Frontend Startup Guide

**Issue**: Frontend not accessible at http://localhost:3000

---

## Quick Fix

### Option 1: Start Frontend Manually (Recommended)

1. **Open a new terminal window**

2. **Navigate to frontend directory**:
   ```bash
   cd "/Users/joshuayang/Desktop/Production engine/mtg-judge-tool-production/frontend"
   ```

3. **Start the frontend**:
   ```bash
   npm run dev
   ```

4. **Wait for compilation**:
   - You should see: "Ready in X seconds"
   - Look for: "Local: http://localhost:3000"

5. **Open browser**: http://localhost:3000

### Option 2: Check What's Running

```bash
# Check if port 3000 is in use
lsof -ti:3000

# Check for Next.js processes
ps aux | grep next

# Kill any stuck processes
pkill -f "next.*dev"
```

### Option 3: Install Dependencies (If Needed)

```bash
cd "/Users/joshuayang/Desktop/Production engine/mtg-judge-tool-production/frontend"
npm install
npm run dev
```

---

## Expected Output

When frontend starts successfully, you should see:

```
▲ Next.js 14.2.0
- Local:        http://localhost:3000
- ready started server on 0.0.0.0:3000
```

---

## Troubleshooting

### Port Already in Use

If port 3000 is already in use:

```bash
# Find what's using port 3000
lsof -ti:3000

# Kill it
kill -9 $(lsof -ti:3000)

# Or use a different port
PORT=3002 npm run dev
```

### Dependencies Missing

```bash
cd frontend
rm -rf node_modules package-lock.json
npm install
npm run dev
```

### Build Errors

Check for TypeScript or build errors:

```bash
cd frontend
npm run build
```

---

## Alternative: Test Backend Directly

While frontend is starting, you can test the backend API directly:

```bash
# Test API
curl -X POST http://localhost:3001/api/process \
  -H "Content-Type: application/json" \
  -d '{"question": "What is trample?"}'
```

---

## Status Check

**Backend**: ✅ Running at http://localhost:3001  
**Frontend**: ⏳ Starting at http://localhost:3000

Once you see "Ready" in the terminal, the frontend will be accessible!

