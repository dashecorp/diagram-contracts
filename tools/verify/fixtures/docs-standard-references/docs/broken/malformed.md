---
title: Malformed and misplaced markers
kind: reference
status: current
owner: lead
describes: [tools]
---

# Malformed and misplaced markers

No space after the colon. <!-- verified-by:tools/verify/x.test.ts > passes -->

An underscore. <!-- verified_by: tools/verify/x.test.ts > passes -->

No title. <!-- verified-by: tools/verify/x.test.ts -->

Not a test file. <!-- verified-by: tools/verify/x.ts > passes -->

A marker spread over two lines. <!-- verified-by:
tools/verify/x.test.ts > passes -->

A marker <!-- verified-by: tools/verify/x.test.ts > passes --> in the middle of its paragraph.

<!-- verified-by: tools/verify/x.test.ts > passes -->

## A heading <!-- verified-by: tools/verify/x.test.ts > passes -->
