// Prints its arguments, the names of its environment variables and its Node options. Node itself adds a few
// variables the runner does not pass: NODE_V8_COVERAGE to every child while the parent collects coverage (ci.yml's
// Tests step does), and on Windows the variables a process there needs. They are left out, so the fixture reads the
// same in CI and on any machine.
const added = new Set(['NODE_V8_COVERAGE'])
const windows = new Set(['HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'USERDOMAIN', 'USERNAME', 'USERPROFILE', 'WINDIR'])
const own = key => !added.has(key) && (process.platform !== 'win32' || !windows.has(key.toUpperCase()))
console.log(JSON.stringify(process.argv.slice(2)))
console.log(Object.keys(process.env).filter(own).sort().join(','))
console.log(process.execArgv.join(' '))
