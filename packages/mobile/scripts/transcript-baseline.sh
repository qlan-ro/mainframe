#!/usr/bin/env bash
set -euo pipefail

app_id=ro.qlan.mainframe.transcriptbench
mode=transcript
if [[ ${1:-} == --sessions ]]; then
  mode=sessions
  shift
fi
document=Documents/$mode-baseline.json
if [[ $# == 2 && $1 == --device ]]; then
  device=$2
  scratch=$(mktemp -d)
  trap 'rm -rf "$scratch"' EXIT
  report="$scratch/transcript-baseline.json"
  previous="$scratch/previous.json"
  copy_report() {
    xcrun devicectl device copy from --device "$device" --domain-type appDataContainer \
      --domain-identifier "$app_id" --source "$document" --destination "$1" >/dev/null 2>&1 || true
  }
  copy_report "$previous"
  xcrun devicectl device process launch --terminate-existing --device "$device" "$app_id" >&2
elif [[ $# == 1 ]]; then
  simulator=$1
  container=$(xcrun simctl get_app_container "$simulator" "$app_id" data)
  report="$container/$document"
  xcrun simctl terminate "$simulator" "$app_id" 2>/dev/null || true
  rm -f "$report"
  xcrun simctl launch "$simulator" "$app_id" >&2
else
  echo "Usage: $0 [--sessions] {SIMULATOR_UDID | --device IPHONE_ID}" >&2
  exit 2
fi

for ((attempt = 0; attempt < 120; attempt++)); do
  if [[ -n ${device:-} ]]; then
    rm -f "$report"
    copy_report "$report"
    if [[ -f "$previous" ]] && node -e '
      const read = path => JSON.parse(require("node:fs").readFileSync(path, "utf8"));
      try {
        const previous = read(process.argv[1]);
        const current = read(process.argv[2]);
        process.exit(current.runId && current.runId === previous.runId ? 0 : 1);
      } catch {
        process.exit(1);
      }
    ' "$previous" "$report"; then
      sleep 5
      continue
    fi
  fi
  if [[ -s "$report" ]] && node -e '
    let result;
    try {
      result = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    } catch {
      process.exit(1);
    }
    if (typeof result?.runId !== "string" || result.runId.length === 0) process.exit(1);
    if (result.error) {
      console.error(result.error);
      process.exit(2);
    }
    if (process.argv[2] === "sessions") {
      if (result.updates?.length !== 20) process.exit(1);
      console.log(JSON.stringify(result, null, 2));
      process.exit(0);
    }
    const { coldFirstRowMs, warmRuns } = result;
    console.log("First open in this process:", coldFirstRowMs.toFixed(2), "ms");
    console.table([30, 60].map(rate => {
      const runs = warmRuns.filter(run => run.rate === rate);
      const medians = Object.fromEntries(Object.keys(runs[0]).map(key => {
        const values = runs.map(run => run[key]).sort((a, b) => a - b);
        return [key, Number(values[1].toFixed(2))];
      }));
      return { ...medians, saturated: medians.achievedRate < rate * 0.95 };
    }));
  ' "$report" "$mode"; then exit 0; else status=$?; fi
  if [[ $status == 2 ]]; then exit 1; fi
  sleep 5
done
echo "No complete $mode benchmark report" >&2
exit 1
