# Push snakeSlug to GitHub

Your project is ready for version control. Follow these steps:

## Option A: Using Git (recommended)

### 1. Install Git (if needed)
Download and install from: https://git-scm.com/download/win  
Restart your terminal/IDE after installing.

### 2. Create a new repository on GitHub
- Go to https://github.com/new
- Name it `snakeSlug` (or your preferred name)
- **Do not** initialize with README, .gitignore, or license (we already have these)
- Click "Create repository"

### 3. Run these commands in a terminal
From the `snakeSlug` folder:

```bash
git init
git add .
git commit -m "Initial commit: Slug of Life game"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/snakeSlug.git
git push -u origin main
```

Replace `YOUR_USERNAME` with your GitHub username.

---

## Option B: Using GitHub Desktop

1. **Install Git** (GitHub Desktop needs it): https://git-scm.com/download/win
2. Open **GitHub Desktop**
3. **File → Add Local Repository** → Select the `snakeSlug` folder  
   - If it says "not a Git repository", use Option A's `git init` first
4. Click **Publish repository** to create the repo on GitHub and push

---

## After pushing
Delete this file (`PUSH_TO_GITHUB.md`) if you no longer need it.
