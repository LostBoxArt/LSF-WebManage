# Third-party notices

LSF-WebManage is distributed under the Apache License 2.0. The runtime
application bundles the following third-party packages together with their transitive
dependencies in the production build (`npm run build`). Their licenses require that this notice be retained
in distributions.

## Bundled in the web build

| Package | License |
| --- | --- |
| react, react-dom | MIT |
| @radix-ui/react-dialog | MIT |
| lucide-react | ISC |

## Server runtime dependencies

| Package | License |
| --- | --- |
| express, express-session | MIT |
| bcrypt | MIT |
| connect-sqlite3 | MIT |
| sqlite3 | BSD-3-Clause |
| nodemailer | MIT-0 |

## Notes

* MIT and ISC require the copyright notice and permission notice to accompany
  copies of the software. The authoritative license texts and copyright
  holders ship inside each package in `node_modules/`; the full dependency
  list with resolved versions is in `package-lock.json`.
* The terminal client in `TUI/` depends on chalk, commander, conf, inquirer,
  ora, table and axios (MIT/BSD-3-Clause).
* See `TUI/package-lock.json` for resolved terminal client dependencies.
* Product names referenced in the documentation are trademarks of their
  respective owners.
