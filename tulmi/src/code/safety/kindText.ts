/**
 * WHAT A TEXT PROVES ABOUT ITS OWN FILE (kinds.ts kindIn): that it is a test, and that what looks like data sets something up.
 *
 * A NAME IS NO PROOF OF A TEST. A shop for exams has `src/app/tests/[id]/page.tsx`, a network tool has `SpeedTest.php`, a search has `OrderSpec.java`: programs, and nobody
 * would have read them. So a file is a test only when its name or folder says so and its text is one: it holds tests that are written the way tests are, or it lies where only
 * tests lie and takes in what they are written with. A helper that shows neither is read like any program, and so is one that merely asserts something.
 *
 * Pure, and in proportion to the text.
 */
import { extOf, isTestPath } from "../project/lang.js";
import { commentsOf, withoutComments } from "./sweep/lines.js";

/** Where nothing but tests lies: a folder of them at the top of the project or of one of its packages, the test half of a Java project, `__tests__`. Not `app/services/spec/`. */
const TEST_ROOT = /^(?:(?:packages|apps|services|libs|modules|crates|plugins)\/[^/]+\/)?(?:tests?|specs?|e2e|cypress|integration[-_]tests?)\/|(?:^|\/)src\/(?:test|androidTest|integrationTest|testFixtures)\/|(?:^|\/)__(?:tests|mocks)__\//i;
/** The names a runner of tests looks for, of which no other program makes use. `SpeedTest.php` is not one. */
const TEST_NAME = /\.(?:test|spec|e2e|cy)\.[cm]?[jt]sx?$|_test\.(?:go|dart|rb|exs?|cpp|cc|c)$|_spec\.rb$|(?:^|\/)conftest\.py$/;
/** A file that is served, or built into the program, by where it lies. */
const SERVED = /(?:^|\/)src\/main\/|(?:^|\/)(?:page|layout|route|template|default|loading|error)\.[cm]?[jt]sx?$|(?:^|\/)\+[\w.]+$/;

/** The path of a test, and of nothing else that anyone would think of. It proves nothing by itself: for the estimate, and for what a finding in it weighs. */
export const testPlace = (path: string): boolean => (TEST_ROOT.test(path) || TEST_NAME.test(path)) && !SERVED.test(path);

/** `uses`: it takes in what tests are written with. `says`: it claims things the way tests do, as a careful program may too. `holds`: there are tests in it. */
interface Signs { uses: RegExp; says?: RegExp; holds: RegExp }
const JS: Signs = {
  uses: /(?:\bfrom\s{0,9}|\brequire\(\s{0,9}|^\s{0,9}import\s{0,9})["'](?:vitest|jest|@jest\/[\w-]+|mocha|chai|ava|tape|uvu|jasmine[\w-]*|node:test|bun:test|cypress|supertest|sinon|@playwright\/test|@testing-library\/[\w/-]+|@vue\/test-utils|@nestjs\/testing|@japa\/[\w-]+)["']|\b(?:jest|vi)\.(?:fn|mock|spyOn)\(/m,
  says: /^\s{0,40}(?:(?:await|return)\s{1,5})?(?:expect(?:\.\w{1,30})?\(|cy\.\w{1,30}\(|assert(?:\.\w{1,30})?\()/m,
  holds: /^\s{0,40}(?:describe|it|test|suite|context|specify)(?:\.\w{1,20}){0,2}(?:\([^()\n]{0,300}\))?\(\s{0,40}["'`]/m,
};
const JVM: Signs = { uses: /^\s{0,9}import\s{1,5}(?:static\s{1,5})?(?:org\.junit|junit\.framework|org\.testng|kotlin\.test|io\.kotest|org\.scalatest|org\.specs2|munit|spock\.lang|org\.mockito|org\.springframework\.boot\.test)\b/m, holds: /^\s{0,40}@(?:Test|ParameterizedTest|RepeatedTest|TestFactory)\b|\bextends\s{1,5}(?:TestCase|Any(?:Fun|Flat|Word|Free)\w{0,10}|(?:Fun|String|Should|Behavior|Describe)Spec|Specification|FunSuite)\b/m };
const SIGNS: Readonly<Record<string, Signs>> = {
  ts: JS, tsx: JS, mts: JS, cts: JS, js: JS, jsx: JS, mjs: JS, cjs: JS, java: JVM, kt: JVM, kts: JVM, scala: JVM, groovy: JVM,
  py: { uses: /^\s{0,40}(?:import|from)\s{1,5}(?:pytest|unittest|hypothesis|nose|django\.test|rest_framework\.test)\b/m, says: /^\s{1,40}assert\s/m, holds: /^\s{0,40}(?:async\s{1,5})?def\s{1,5}test_?\w{0,100}\(|^class\s{1,5}\w{1,80}\([^)\n]{0,100}TestCase\b|^@pytest\.(?:fixture|hookimpl)\b/m },
  go: { uses: /^\s{0,9}(?:import\s{1,5})?(?:_\s{1,5})?"testing"/m, holds: /^func\s{1,5}(?:Test|Benchmark|Fuzz|Example)\w{0,100}\(/m },
  rs: { uses: /^\s{0,40}#\[(?:\w{1,30}::){0,2}(?:test|rstest|bench)\b/m, holds: /^\s{0,40}#\[(?:\w{1,30}::){0,2}(?:test|rstest|bench)\b/m },
  rb: { uses: /^\s{0,40}(?:RSpec\.\w{3,20}|FactoryBot\.define|require\s{1,5}["'](?:spec_helper|rails_helper|test_helper|rspec|minitest\/autorun)["'])/m, says: /^\s{0,40}(?:expect(?:\(|\s{0,3}\{)|assert\w{0,30}[ (])/m, holds: /^\s{0,40}(?:RSpec\.)?(?:describe|context|feature|it|specify|scenario|shared_examples)\b[^\n]{0,300}(?:\bdo\b|\{)|^\s{0,40}class\s{1,5}[\w:]{1,80}\s{0,3}<\s{0,3}(?:Minitest::Test|[\w:]{0,60}(?:TestCase|IntegrationTest))\b/m },
  php: { uses: /^\s{0,9}use\s{1,5}(?:PHPUnit\\|Illuminate\\Foundation\\Testing\\|Pest\\|function\s{1,5}Pest\\)|\bextends\s{1,5}\\?[\w\\]{0,80}TestCase\b/m, says: /^\s{0,40}expect\(/m, holds: /\bextends\s{1,5}\\?[\w\\]{0,80}TestCase\b|^\s{0,9}(?:it|test|describe)\(\s{0,9}["']/m },
  dart: { uses: /^\s{0,9}import\s{1,5}["']package:(?:flutter_test|test|integration_test|mocktail|mockito)\//m, holds: /^\s{0,40}(?:test|testWidgets|group|blocTest(?:<[^>\n]{0,80}>)?)\(/m },
  swift: { uses: /^\s{0,9}(?:@testable\s{1,5})?import\s{1,5}(?:XCTest|Testing|Quick|Nimble)\b/m, holds: /:\s{0,3}(?:XCTestCase|QuickSpec)\b|^\s{0,40}@(?:Test|Suite)\b/m },
  cs: { uses: /^\s{0,9}(?:global\s{1,5})?using\s{1,5}(?:Xunit|NUnit\.Framework|Microsoft\.VisualStudio\.TestTools)\b/m, holds: /^\s{0,40}\[(?:Fact|Theory|Test|TestCase|TestMethod|TestFixture|TestClass)\b/m },
  ex: { uses: /^\s{0,9}use\s{1,5}[\w.]{0,60}Case\b/m, holds: /^\s{0,40}test\s{1,5}"/m },
  cpp: { uses: /^\s{0,9}#include\s{1,5}[<"](?:gtest|gmock|catch2|doctest|boost\/test)\b/m, holds: /^\s{0,40}(?:TEST(?:_F|_P)?|TEST_CASE|BOOST_AUTO_TEST_CASE)\(/m },
};
const SAME: Readonly<Record<string, string>> = { exs: "ex", cc: "cpp", c: "cpp" };

/** Whether a file is a test: its path says so and its text is one. In a language with no signs here nothing is proven. */
export function isTestText(path: string, text: string): boolean {
  if (!isTestPath(path) || SERVED.test(path)) return false;
  const ext = extOf(path);
  const s = SIGNS[SAME[ext] ?? ext];
  if (!s) return false;
  const code = withoutComments(text, commentsOf(path, text));
  const uses = s.uses.test(code);
  return (uses && testPlace(path)) || ((uses || !!s.says?.test(code)) && s.holds.test(code));
}

// ------------------------------------------------- data that sets something up

/** More text than this in one file of data is a table. */
const SETTINGS_MAX = 200_000;
/** A file of data this small is settings as soon as something in it is switched on or off, or allowed to all. */
export const SMALL_DATA = 20_000;
const key = (words: string): RegExp => new RegExp(`(?:^|[{,\\s.])["']?(?:${words})["']?\\s{0,9}[:=]`, "im");

/** Who may do what in a cloud, and what is set up there. Two signs that belong together, wherever the file lies. */
const RIGHTS: ReadonlyArray<readonly RegExp[]> = [
  [key("Statement"), key("Effect")], [key("PolicyDocument|AssumeRolePolicyDocument|CORSRules|containerDefinitions|AWSTemplateFormatVersion|IpPermissions|CidrIp")],
  [key("apiVersion"), key("kind")], [key("bindings"), key("role"), key("members")], [/["']?type["']?\s{0,9}:\s{0,9}["']?(?:AWS::|Microsoft\.|aws_|google_|azurerm_)/i], [/schema\.management\.azure\.com|deploymentTemplate\.json/i],
  [key("provider|resource"), /["'](?:aws|google|azurerm|kubernetes)(?:_\w{1,60})?["']\s{0,9}:/],
];
/** Words nobody would use but to set something up: they count in a folder of translations or of test data too. */
const SURE_SETTINGS = key("reject_?unauthorized|strict_?ssl|ssl_?verify|verify_?(?:ssl|tls|certs?|peer)|insecure_?skip_?\\w{1,20}|allowed_?(?:origins|hosts)|content_?security_?policy|access-control-allow-\\w{1,20}|same_?site|http_?only");
/** Anywhere in the name of a field: `sslRequired`, `ViewerProtocolPolicy`, `adminPassword`. */
const SETTINGS = new RegExp(`(?:^|[{,\\s.])["']?[\\w-]{0,40}?(?:${"cors|origin|csp|tls|ssl|insecure|verify|secur|debug|cookie|session|jwt|oauth|auth|credential|permission|roles|acl|policy|policies|rules|allow|deny|whitelist|blacklist|proxy|proxies|redirect|rewrite|headers|hostname|port|endpoint|base_?url|database|redis|smtp|bucket|rate_?limit|api_?key|csrf|webhook|public|private|encrypt|protocol|password|scopes?|admin"})[\\w-]{0,40}["']?\\s{0,9}[:=]`, "im");
const SWITCH = /[:=[,]\s{0,9}(?:true|false|["']?\*["']?)\s{0,9}(?:[,}\]\n]|$)/i;

/** What a file that looks like data by its path is by its text: who may do what (`infra`), settings (`config`), or null: data. `plain`: it lies where only words or test data lie. */
export function settingsIn(text: string, plain: boolean): "infra" | "config" | null {
  if (RIGHTS.some((all) => all.every((re) => re.test(text)))) return "infra";
  if (SURE_SETTINGS.test(text)) return "config";
  if (plain || text.length > SETTINGS_MAX) return null;
  // In doubt it is settings: only a table with none of these words, and small data with nothing switched in it, is left to the rules.
  return SETTINGS.test(text) || (text.length <= SMALL_DATA && SWITCH.test(text)) ? "config" : null;
}
