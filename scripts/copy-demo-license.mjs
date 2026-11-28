import { copyFileSync } from "node:fs"

copyFileSync(new URL("../LICENSE", import.meta.url), new URL("../docs/license.txt", import.meta.url))
