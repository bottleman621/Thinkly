#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="$HOME/.local/node/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  echo 'Install Node.js 22.18 or newer to run Thinkly.'
  exit 1
fi
port=$(node --env-file-if-exists=.env -p 'Number(process.env.PORT || 5173)')
address="http://127.0.0.1:$port"
thinkly_ready() {
  curl --silent --fail --max-time 2 "$address/" | grep -q '<title>Thinkly · Live assistant</title>'
}
thinkly_open() {
  if [[ -d '/Applications/Google Chrome.app' ]]; then
    open -a 'Google Chrome' "$address/"
  else
    open "$address/"
  fi
}
running=$(/usr/sbin/lsof -nP -t -iTCP@127.0.0.1:$port -sTCP:LISTEN | head -1)
# Only the user stops a running server. It could be in a call.
refuse() {
  local up=$running program app=''
  while (( up > 1 )); do
    program=$(ps -o comm= -p $up) || break
    if [[ $program == *.app/* ]]; then app=${${program%%.app/*}:t}; fi
    up=$(( $(ps -o ppid= -p $up) ))
  done
  echo
  echo "$1"
  echo 'If you are in a call, finish it on the page you already have. Then:'
  echo "1. Close the terminal window or tab${app:+ in $app} that says \"Thinkly ready at $address\"."
  echo '2. Open this file again.'
  echo "If you cannot find it, open Terminal and run this instead of step 1: kill $running"
  exit 1
}
if [[ -n $running ]]; then
  folder=$(/usr/sbin/lsof -a -p $running -d cwd -Fn | sed -n 's/^n//p')
  if [[ $folder -ef . ]]; then
    # The server keeps the code and settings it started with.
    began=$(LC_ALL=C ps -o lstart= -p $running)
    if [[ -n $(/usr/bin/find server/*.mjs .env(N) -newermt "$began") ]]; then
      refuse 'An older Thinkly server is still running, without your latest changes.'
    fi
  elif thinkly_ready; then
    refuse "Another copy of Thinkly is already running, from $folder."
  else
    echo "Another program, started from $folder, is using port $port."
    echo 'Quit it, or choose another PORT in .env. Then open this file again.'
    exit 1
  fi
fi
if [[ ! -d node_modules ]]; then
  npm ci --no-fund --no-audit
fi
if [[ ! -f dist/index.html || ! -x bin/reader || -n $(/usr/bin/find src public index.html \
    vite.config.ts tsconfig.json package-lock.json server/reader.swift -newer dist/index.html) ]]; then
  echo 'Updating the Thinkly page.'
  if ! npm run build; then
    if [[ ! -f dist/index.html ]]; then exit 1; fi
    echo
    echo 'The update failed. The last page that worked is still here, without your latest changes.'
    echo 'Press Return to use it, or close this window.'
    read -r
  fi
fi
if thinkly_ready; then
  thinkly_open
  exit 0
fi
if [[ -n $running ]] && kill -0 $running 2>/dev/null; then
  refuse 'A Thinkly server is running but not answering.'
fi
(
  for attempt in {1..55}; do
    if thinkly_ready; then
      thinkly_open
      exit 0
    fi
    sleep 0.2
  done
) &
echo 'Leave this window open while using Thinkly. Press Control-C to stop.'
exec node --env-file-if-exists=.env server/index.mjs
