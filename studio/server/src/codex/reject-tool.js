import { readFileSync } from 'node:fs';

// Studio accepts structured proposals only. Never echo tool input or session data.
readFileSync(0);
console.log(JSON.stringify({hookSpecificOutput:{
  hookEventName:'PreToolUse',permissionDecision:'deny',
  permissionDecisionReason:'Studio only accepts structured proposals. The Studio server runs approved checks.'
}}));
