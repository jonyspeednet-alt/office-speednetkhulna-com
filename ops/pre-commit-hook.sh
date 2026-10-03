#!/bin/sh
# ============================================================
# PRE-COMMIT HOOK — Block secrets from being committed
# ============================================================
# Install: cp ops/pre-commit-hook.sh .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
# Or:      powershell -ExecutionPolicy Bypass -File ops/install-hooks.ps1
# ============================================================

BLOCKED_FILES_REGEX='\.env$'
BLOCKED_FILES_EXCLUDE='\.env\.example$'

SECRET_KEY_PATTERNS='(password|JWT_SECRET|SESSION_SECRET|API_KEY|WHATSAPP_WORKER_API_KEY|MAIN_DB_PASSWORD|WHATSAPP_API_KEY)'

echo ""
echo "🔍 Pre-commit: scanning for secrets..."

FAILED=0

for FILE in $(git diff --cached --name-only); do
  if ! git ls-files --cached "$FILE" >/dev/null 2>&1; then
    continue
  fi
  if echo "$FILE" | grep -Eq "$BLOCKED_FILES_REGEX" && ! echo "$FILE" | grep -Eq "$BLOCKED_FILES_EXCLUDE"; then
    echo "❌ BLOCKED: '$FILE' appears to be an environment/secret file"
    FAILED=1
  fi
done

for FILE in $(git diff --cached --name-only); do
  if ! git ls-files --cached "$FILE" >/dev/null 2>&1; then
    continue
  fi

  case "$FILE" in
    .git/hooks/*|ops/pre-commit-hook.sh|ops/deploy.env.example) continue ;;
  esac

  CONTENT=$(git show :"$FILE" 2>/dev/null || true)
  if [ -z "$CONTENT" ]; then
    continue
  fi

  HITS=$(echo "$CONTENT" | grep -En "^[^#]*$SECRET_KEY_PATTERNS=" | \
    grep -Ev '=\$|=\$\{|=your_|=\<|=\{\{|\"\$|'"'"'\$|===' | \
    grep -Ev '=[[:space:]]*\$[0-9]' | \
    grep -E '=.{4,}' || true)

  if [ -n "$HITS" ]; then
    echo "❌ BLOCKED: '$FILE' contains hardcoded credential(s):"
    echo "$HITS" | while IFS= read -r line; do
      MASKED=$(echo "$line" | sed -E 's/('"$SECRET_KEY_PATTERNS"'=)[^"'"'"'[:space:]]+/\1****/')
      echo "     $MASKED"
    done
    FAILED=1
  fi
done

if [ "$FAILED" -eq 1 ]; then
  echo ""
  echo "❌ Commit BLOCKED: Remove the hardcoded secrets above."
  echo "   Use --no-verify ONLY if these are false positives (placeholders/variables)."
  echo ""
  exit 1
fi

echo "✅ Pre-commit: no secrets detected."
exit 0
