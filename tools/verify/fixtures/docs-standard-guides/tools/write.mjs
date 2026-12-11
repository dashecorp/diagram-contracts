// A step that writes into the directory it runs in.
import { writeFileSync } from 'node:fs'
writeFileSync('written.txt', 'a guide step wrote this\n')
