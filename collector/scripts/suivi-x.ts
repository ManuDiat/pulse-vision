// Diagnostic sans base : le compte secondaire suit-il ces comptes ? Lecture seule.
import { xAccountView } from "../lib/x";
for (const h of process.argv.slice(2)) {
  try {
    console.log(JSON.stringify(await xAccountView(h, 1)));
  } catch (e) {
    console.log(`@${h} : ${e instanceof Error ? e.message : e}`);
  }
}
