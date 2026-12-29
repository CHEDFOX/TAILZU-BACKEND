/**
 * THE WAYS A PASSWORD STANDS IN A FILE, for the tests of what a model is shown (docs/code-safety.md). One a line: a path, then its text. "@@" is where the
 * password goes, "⏎" a new line, "‘" a back quote, "§{" a dollar and a brace. No password stands here: the tests put made-up ones in.
 */
const shapes = (s: string): Array<[string, string]> => s.split("\n").filter((l) => l.includes(" ¦ ")).map((l) => {
  const at = l.indexOf(" ¦ ");
  return [l.slice(0, at), `${l.slice(at + 3).replaceAll("⏎", "\n").replaceAll("‘", "`").replaceAll("§{", "${")}\n`];
});

/** Found by a review, and those that go with them. */
export const FOUND = shapes(String.raw`
a.go ¦ package a⏎var dsn = "root:@@@tcp(127.0.0.1:3306)/shop"
a.go ¦ package a⏎func f(){ sql.Open("mysql", "shop:@@@/shop?parseTime=true") }
a.go ¦ package a⏎func f(){ os.Setenv("DB_PASSWORD", "@@") }
a.go ¦ package a⏎func f(){ smtp.PlainAuth("", "me@x.y", "@@", "mail.x.y") }
A.java ¦ class A { void f() { DriverManager.getConnection(url, "root", "@@"); } }
A.java ¦ class A { void f() { ds.setPassword("@@"); } }
A.java ¦ class A { void f() { new UsernamePasswordCredentials("me", "@@"); } }
A.java ¦ class A { static final char[] PASSWORD = "@@".toCharArray(); }
A.java ¦ class A { @Value("§{db.password:@@}") String p; }
A.java ¦ class A { void f() { new PasswordAuthentication("me", "@@".toCharArray()); } }
A.kt ¦ val password: String by lazy { "@@" }
a.php ¦ <?php⏎$c = mysqli_connect("localhost", "root", "@@", "shop");
a.php ¦ <?php⏎$c = new PDO('mysql:host=x', 'root', '@@');
a.php ¦ <?php⏎define('DB_PASSWORD', '@@');
a.php ¦ <?php⏎return ['password' => env('DB_PASSWORD', '@@')];
a.php ¦ <?php⏎$cfg['blowfish_secret'] = '@@';
a.php ¦ <?php⏎const PASS = <<<X⏎@@⏎X;
a.py ¦ import psycopg2⏎psycopg2.connect("dbname=x user=y password=@@")
a.py ¦ import smtplib⏎s.login("me@x.y", "@@")
a.py ¦ import pymysql⏎pymysql.connect("localhost", "root", "@@", "shop")
a.py ¦ SECRET_KEY = (⏎    '@@'⏎)
a.py ¦ SECRET_KEY = """⏎@@⏎"""
a.py ¦ DATABASES = {"default": {"USER": "x", "PASSWORD":⏎   "@@"}}
a.py ¦ auth = ("me", "@@")⏎requests.get(u, auth=auth)
a.py ¦ requests.get(u, auth=("me", "@@"))
a.py ¦ ssh.connect("h", username="me", password="@@")
a.rb ¦ ENV['DB_PASSWORD'] ||= '@@'
a.rb ¦ x = { :password => "@@" }
a.rb ¦ password = %q(@@)
a.rb ¦ http.basic_auth 'me', '@@'
a.rb ¦ authenticate_with_http_basic { |u, p| u == "a" && p == "@@" }
a.rb ¦ http_basic_authenticate_with name: "a", password: "@@"
a.rb ¦ Rails.application.config.secret_key_base = '@@'
a.ex ¦ config :shop, Shop.Repo, username: "x", password: "@@"
a.exs ¦ config :shop, secret_key_base: "@@"
a.clj ¦ {:user "x" :password "@@"}
a.clj ¦ (def db-password "@@")
a.lua ¦ local password = "@@"
a.pl ¦ my $dbh = DBI->connect("dbi:mysql:x", "root", "@@");
a.ps1 ¦ $Password = '@@'
a.ps1 ¦ $s = ConvertTo-SecureString "@@" -AsPlainText -Force
a.bat ¦ set PASSWORD=@@
a.sh ¦ mysql -u root -p@@ shop
a.sh ¦ mysqldump --user=root --password=@@ shop
a.sh ¦ PGPASSWORD=@@ psql -h x
a.sh ¦ sshpass -p '@@' ssh me@h
a.sh ¦ redis-cli -a @@ ping
a.sh ¦ curl -u me:@@ https://x.y
a.sh ¦ echo "root:@@" | chpasswd
a.sh ¦ docker login -u me -p @@
a.sh ¦ read -r PASS <<< "@@"
a.sh ¦ PASS=$(echo @@)
a.sh ¦ wget --http-password=@@ https://x
a.sh ¦ openssl enc -k @@ -in a
a.sh ¦ openssl pkcs12 -passout pass:@@
Dockerfile ¦ FROM x⏎ENV DB_PASSWORD @@
Dockerfile ¦ FROM x⏎RUN echo 'root:@@' | chpasswd
Dockerfile ¦ FROM x⏎ARG TOKEN=@@
a.yml ¦ db:⏎  password: @@
a.yml ¦ db:⏎  password: >-⏎    @@
a.yml ¦ db:⏎  password:⏎    @@
a.yml ¦ db: {user: x, password: @@}
a.yml ¦ x: &pw @@⏎db:⏎  password: *pw
a.yml ¦ kind: Secret⏎stringData:⏎  db: @@
a.yml ¦ command: ["redis-server", "--requirepass", "@@"]
a.yml ¦ command: redis-server --requirepass @@
a.yml ¦ - POSTGRES_PASSWORD=@@
a.xml ¦ <property name="password" value="@@"/>
a.xml ¦ <property name="password"><value>@@</value></property>
a.xml ¦ <server><username>x</username><password>@@</password></server>
a.properties ¦ spring.datasource.password=@@
a.properties ¦ spring.datasource.password = \⏎  @@
a.ini ¦ [db]⏎password = @@
a.tf ¦ resource "x" "y" { password = "@@" }
a.tf ¦ variable "db_password" {⏎  default = "@@"⏎}
a.tf ¦ user_data = <<EOF⏎export DB_PASSWORD=@@⏎EOF
a.sql ¦ create user x with password '@@';
a.sql ¦ CREATE USER 'x'@'%' IDENTIFIED BY '@@';
a.sql ¦ ALTER ROLE x PASSWORD '@@';
a.sql ¦ SET PASSWORD FOR 'x'@'%' = PASSWORD('@@');
a.sql ¦ insert into users (name, password) values ('admin', '@@');
a.sql ¦ insert into users (name, email, password)⏎values⏎  ('admin', 'a@b.c', '@@');
a.cs ¦ var c = "Server=x;Database=y;User Id=sa;Password=@@;";
a.cs ¦ var c = new NetworkCredential("me", "@@");
a.swift ¦ let password: String = "@@"
a.swift ¦ let p = Credentials(user: "x", password: "@@")
a.m ¦ NSString *password = @"@@";
a.dart ¦ const password = '@@';
a.rs ¦ const PASSWORD: &str = "@@";
a.c ¦ #define DB_PASSWORD "@@"
a.c ¦ char password[] = "@@";
a.cpp ¦ std::string password{"@@"};
a.js ¦ const password = String.raw‘@@‘;
a.js ¦ mysql.createConnection("mysql://root:@@@h/x")
a.js ¦ if (req.body.password === "@@") ok();
a.js ¦ if ("@@" === password) ok();
a.js ¦ const users = [["admin", "@@"]]; // user, password
a.js ¦ const users = { admin: "@@" };
a.js ¦ bcrypt.compare("@@", hash)
a.js ¦ new Sequelize("db", "root", "@@", {})
a.js ¦ process.env.JWT_SECRET = "@@"
a.js ¦ jwt.sign({a:1}, "@@")
a.js ¦ jwt.verify(token, '@@', cb)
a.js ¦ crypto.createHmac("sha256", "@@")
a.js ¦ app.use(session({ secret: ["@@"] }))
a.js ¦ app.use(cookieParser("@@"))
a.py ¦ jwt.encode(p, "@@", algorithm="HS256")
a.py ¦ hmac.new(b"@@", m, "sha256")
a.py ¦ Fernet(b"@@")
a.go ¦ jwt.Parse(t, func(*jwt.Token) (any, error) { return []byte("@@"), nil })
a.go ¦ hmac.New(sha256.New, []byte("@@"))
A.java ¦ Jwts.builder().signWith(SignatureAlgorithm.HS256, "@@")
A.java ¦ new SecretKeySpec("@@".getBytes(), "AES")
a.php ¦ <?php JWT::encode($p, '@@', 'HS256');
a.php ¦ <?php openssl_encrypt($d, 'aes-256-cbc', '@@');
README.txt ¦ The admin password is @@
a.js ¦ // password: @@
a.js ¦ /* the db password is @@ */
a.toml ¦ password = '''@@'''
a.json ¦ {"password":"@@"}
a.json ¦ {"users":[{"login":"x","pwd":"@@"}]}
a.html ¦ <input type="password" value="@@">
a.html ¦ <input type="hidden" name="api_key" value="@@">
a.vue ¦ <template><Login :password="'@@'" /></template>
a.graphql ¦ mutation { login(user: "x", password: "@@") { t } }
a.http ¦ POST https://x.y/login⏎⏎{"user":"x","password":"@@"}
a.erb ¦ <% password = "@@" %>
a.jsp ¦ <% String password = "@@"; %>
a.scala ¦ val password = """@@"""
a.groovy ¦ def password = "@@"
Jenkinsfile ¦ sh "mvn deploy -Dpassword=@@"
a.hs ¦ password = "@@"
a.nim ¦ const password = "@@"
a.vb ¦ Dim password As String = "@@"
a.sol ¦ string constant password = "@@";
a.r ¦ password <- "@@"
a.jl ¦ password = "@@"
a.cob ¦        01 WS-PASSWORD PIC X(10) VALUE "@@".
a.ml ¦ let password = "@@"
a.lisp ¦ (setq password "@@")
a.tcl ¦ set password "@@"
a.ahk ¦ password := "@@"
`);
/** Every language and tool a password was thought of in, whether a rule knows it or not. */
export const WIDE = shapes(String.raw`
a.go ¦ cfg := mysql.Config{User: "shop", Passwd: "@@", Net: "tcp"}
a.go ¦ d := gomail.NewDialer("smtp.x.y", 587, "me", "@@")
a.go ¦ client := redis.NewClient(&redis.Options{Addr: "x:6379", Password: "@@", DB: 0})
a.go ¦ if subtle.ConstantTimeCompare([]byte(p), []byte("@@")) == 1 { // admin password
a.go ¦ req.SetBasicAuth("me", "@@")
a.go ¦ const (⏎	user = "x"⏎	pass = "@@"⏎)
a.go ¦ os.Getenv("DB_PASS"); if pass == "" { pass = "@@" }
a.go ¦ var users = map[string]string{"admin": "@@"}
A.java ¦ props.put("mail.smtp.password", "@@");
A.java ¦ props.setProperty("password", "@@");
A.java ¦ keyStore.load(in, "@@".toCharArray());
A.java ¦ String url = "jdbc:mysql://h/shop?user=root&password=@@";
A.java ¦ auth.inMemoryAuthentication().withUser("admin").password("{noop}@@").roles("ADMIN");
A.java ¦ @ConfigProperty(name = "db.password", defaultValue = "@@") String p;
A.java ¦ private static final String PW = "@@";
A.java ¦ if (password.equals("@@")) return true;
A.java ¦ if ("@@".equals(password)) return true;
A.java ¦ Map.of("user", "x", "password", "@@");
A.java ¦ Algorithm.HMAC256("@@");
A.java ¦ builder.basicAuthentication("me", "@@");
A.kt ¦ buildConfigField("String", "API_SECRET", "\"@@\"")
build.gradle.kts ¦ signingConfigs { create("release") { storePassword = "@@" } }
A.kt ¦ install(Authentication) { basic { validate { c -> if (c.name == "a" && c.password == "@@") X else null } } }
A.kt ¦ const val DB_PWD = "@@"
A.kt ¦ val creds = Pair("admin", "@@")
A.scala ¦ val conf = Map("user" -> "x", "password" -> "@@")
A.scala ¦ .option("password", "@@")
A.cs ¦ services.AddDbContext<Db>(o => o.UseNpgsql("Host=h;Username=x;Password=@@"));
A.cs ¦ new SqlCredential("sa", secure); var plain = "@@"; // password
A.cs ¦ [DataRow("admin", "@@")]⏎public void SignsIn(string user, string password)
A.cs ¦ await userManager.CreateAsync(admin, "@@");
A.cs ¦ var key = Encoding.UTF8.GetBytes("@@"); var c = new SigningCredentials(new SymmetricSecurityKey(key), "HS256");
A.cs ¦ public string Password { get; set; } = "@@";
A.fs ¦ let password = "@@"
A.vb ¦ conn.ConnectionString = "Server=x;Uid=y;Pwd=@@;"
A.vb ¦ Const DB_PASSWORD = "@@"
a.php ¦ <?php⏎$db['default'] = array('hostname' => 'x', 'username' => 'root', 'password' => '@@');
a.php ¦ <?php⏎if ($_POST['pass'] == '@@') { $_SESSION['ok'] = 1; }
a.php ¦ <?php⏎if (md5($_POST['pass'] . '@@') === $h) {}
a.php ¦ <?php⏎$mail->Password = '@@';
a.php ¦ <?php⏎$mail->Username = 'me'; $mail->Password = "@@";
a.php ¦ <?php⏎$redis->auth('@@');
a.php ¦ <?php⏎ftp_login($c, 'me', '@@');
a.php ¦ <?php⏎private $passwort = '@@';
a.php ¦ <?php⏎'connections' => ['mysql' => ['username' => 'x', 'password' => env('DB_PW') ?: '@@']],
a.php ¦ <?php⏎curl_setopt($c, CURLOPT_USERPWD, 'me:@@');
a.php ¦ <?php⏎$app->basicAuth(['admin' => '@@']);
a.py ¦ engine = create_engine("postgresql+psycopg2://shop:@@@db/shop")
a.py ¦ PASSWORDS = ["@@"]
a.py ¦ USERS = {"admin": "@@"}
a.py ¦ user = User.objects.create_superuser("admin", "a@b.co", "@@")
a.py ¦ user.set_password("@@")
a.py ¦ app.config["SECRET_KEY"] = "@@"
a.py ¦ app.config.update(SECRET_KEY="@@", DEBUG=True)
a.py ¦ app.secret_key = b'@@'
a.py ¦ parser.add_argument("--password", default="@@")
a.py ¦ parser.add_argument("--db-pass", help="the password", type=str, default='@@')
a.py ¦ os.environ.setdefault("PGPASSWORD", "@@")
a.py ¦ password: str = Field(default="@@")
a.py ¦ password = getpass() or "@@"
a.py ¦ client = MongoClient("h", 27017, username="x", password="@@")
a.py ¦ if secrets.compare_digest(credentials.password, "@@"): ok()
a.py ¦ child.expect("password:"); child.sendline("@@")
a.py ¦ child.expect("assword:")⏎child.sendline("@@")
a.py ¦ zip.extractall(pwd=b"@@")
a.py ¦ ftp = FTP("h", "me", "@@")
a.py ¦ r = redis.from_url("redis://:@@@h:6379/0")
a.py ¦ cfg = dict(user="x", passwd="@@")
a.py ¦ page.fill("#password", "@@")
a.py ¦ driver.find_element(By.ID, "password").send_keys("@@")
a.py ¦ mot_de_passe = "@@"
a.py ¦ contraseña = "@@"
a.py ¦ 密码 = "@@"
a.py ¦ пароль = "@@"
a.py ¦ # login: me / @@
a.py ¦ cur.execute("INSERT INTO users (login, passwd) VALUES (%s, %s)", ("admin", "@@"))
a.py ¦ subprocess.run(["mysql", "-uroot", "-p@@", "shop"])
a.py ¦ os.system("echo @@ | sudo -S reboot")
a.py ¦ """⏎Admin password:⏎    @@⏎"""
a.rb ¦ User.create!(email: "a@b.co", password: "@@", password_confirmation: "@@")
a.rb ¦ config.password = '@@'
a.rb ¦ PASSWORDS = %w[@@ letmein]
a.rb ¦ Net::SSH.start('h', 'me', password: '@@')
a.rb ¦ fill_in "Password", with: "@@"
a.rb ¦ JWT.encode payload, '@@', 'HS256'
a.rb ¦ Mysql2::Client.new(host: "h", username: "root", password: "@@")
a.rb ¦ password = <<~X⏎  @@⏎X
a.rb ¦ secret = ENV.fetch("APP_SECRET") { "@@" }
a.rb ¦ @password ||= "@@"
a.rs ¦ let password = String::from("@@");
a.rs ¦ let password = "@@".to_string();
a.rs ¦ let key = DecodingKey::from_secret("@@".as_ref());
a.rs ¦ let key = EncodingKey::from_secret(b"@@");
a.rs ¦ .password("@@")
a.rs ¦ let creds = Credentials::new("me".to_owned(), "@@".to_owned());
a.rs ¦ let p = env::var("DB_PASSWORD").unwrap_or("@@".into());
a.rs ¦ let p = env::var("DB_PASSWORD").unwrap_or_else(|_| "@@".to_string());
a.rs ¦ let password = r#"@@"#;
a.c ¦ if (strcmp(password, "@@") == 0) return 1;
a.c ¦ mysql_real_connect(c, "h", "root", "@@", "shop", 0, NULL, 0);
a.c ¦ static const char *kPassword = "@@";
a.c ¦ WiFi.begin("home", "@@"); // ssid, password
a.ino ¦ const char* ssid = "home";⏎const char* password = "@@";
a.cpp ¦ QSqlDatabase db; db.setPassword("@@");
a.cpp ¦ constexpr auto kSecret = "@@"sv;
a.cpp ¦ cfg["password"] = "@@";
a.m ¦ [db setPassword:@"@@"];
a.m ¦ NSDictionary *d = @{@"user": @"x", @"password": @"@@"};
a.m ¦ #define kAPISecret @"@@"
a.swift ¦ let credential = URLCredential(user: "me", password: "@@", persistence: .none)
a.swift ¦ static let secret: String = { return "@@" }()
a.swift ¦ guard password == "@@" else { return }
a.dart ¦ final creds = {'user': 'x', 'password': '@@'};
a.dart ¦ await auth.signInWithEmailAndPassword(email: 'a@b.co', password: '@@');
a.dart ¦ TextEditingController(text: '@@'); // password
a.ts ¦ export const config = { db: { user: "x", password: "@@" } };
a.ts ¦ private readonly password = '@@';
a.ts ¦ const { DB_PASSWORD = "@@" } = process.env;
a.ts ¦ const pw = process.env.PW ?? "@@";
a.ts ¦ await page.type('input[name=password]', '@@');
a.ts ¦ await page.getByLabel("Password").fill("@@");
a.ts ¦ cy.get('#pass').type('@@{enter}');
a.ts ¦ await prisma.user.create({ data: { name: "admin", password: await hash("@@", 10) } });
a.ts ¦ const hash = bcrypt.hashSync("@@", 10);
a.ts ¦ knex({ client: "pg", connection: { host: "h", user: "x", password: "@@" } });
a.ts ¦ const client = new Client("postgres://shop:@@@h:5432/shop");
a.ts ¦ nodemailer.createTransport({ auth: { user: "me", pass: "@@" } });
a.ts ¦ basicAuth({ users: { admin: "@@" }, challenge: true })
a.ts ¦ const [user, password] = ["admin", "@@"];
a.ts ¦ const login = (u: string, p: string) => u === "admin" && p === "@@";
a.ts ¦ switch (password) { case "@@": return true; }
a.ts ¦ ["@@"].includes(password)
a.ts ¦ setPassword("@@");
a.ts ¦ localStorage.setItem("password", "@@");
a.ts ¦ headers: { "x-api-secret": "@@" }
a.ts ¦ curl = ‘curl -u admin:@@ https://x.y‘
a.ts ¦ const url = ‘mongodb://root:@@@§{host}/shop‘;
a.ts ¦ session({ store, secret: process.env.S || "@@" })
a.ts ¦ export default { users: [{ name: "root", pw: "@@" }] }
a.tsx ¦ <Login user="admin" password="@@" />
a.tsx ¦ <input type="password" defaultValue="@@" />
a.tsx ¦ const [password, setPassword] = useState("@@");
a.tsx ¦ <p>Demo login: admin / @@</p>
a.tsx ¦ <p>Use password <b>@@</b></p>
a.ex ¦ password = "@@"
a.ex ¦ Bcrypt.hash_pwd_salt("@@")
a.ex ¦ config :shop, :basic_auth, username: "a", password: "@@"
a.erl ¦ {password, "@@"}
a.erl ¦ -define(PASSWORD, "@@").
a.hs ¦ defaultConnectInfo { connectUser = "x", connectPassword = "@@" }
a.clj ¦ (jdbc/get-connection {:dbtype "pg" :user "x"⏎   :password "@@"})
a.lua ¦ red:auth("@@")
a.lua ¦ local cfg = { user = "x", password = "@@" }
a.lua ¦ local pw = [[@@]]
a.pl ¦ my $password = q{@@};
a.pl ¦ my %h = (user => 'x', password => '@@');
a.r ¦ dbConnect(drv, user = "x", password = "@@")
a.jl ¦ conn = LibPQ.Connection("host=h user=x password=@@")
a.groovy ¦ withCredentials([]) { sh 'docker login -u me -p @@ reg.x.y' }
a.groovy ¦ credentials { username = "me"⏎ password = "@@" }
a.pas ¦ const Password = '@@';
a.pas ¦ Password := '@@';
a.f90 ¦ character(len=20) :: password = '@@'
a.adb ¦ Password : constant String := "@@";
a.cbl ¦ MOVE "@@" TO WS-PASSWORD.
a.abap ¦ lv_password = '@@'.
a.matlab ¦ password = '@@';
a.vbs ¦ strPassword = "@@"
a.applescript ¦ set thePassword to "@@"
a.applescript ¦ do shell script "x" user name "me" password "@@" with administrator privileges
a.exp ¦ expect "assword:"⏎send "@@\r"
a.exp ¦ set password "@@"
a.el ¦ (setq smtp-pass "@@")
a.rkt ¦ (define password "@@")
a.zig ¦ const password: []const u8 = "@@";
a.v ¦ const password = '@@'
a.cr ¦ PASSWORD = "@@"
a.sh ¦ export DB_PASS='@@'
a.sh ¦ export SECRET="@@" && ./run
a.sh ¦ DB_PASS=§{DB_PASS:-@@}
a.sh ¦ : "§{DB_PASSWORD:=@@}"
a.sh ¦ declare -r PASSWORD=@@
a.sh ¦ PASSWORDS=(@@ letmein)
a.sh ¦ if [ "$PASSWORD" = "@@" ]; then echo ok; fi
a.sh ¦ case "$pass" in "@@") echo ok;; esac
a.sh ¦ echo '@@' | docker login -u me --password-stdin
a.sh ¦ echo "@@" | sudo -S ls
a.sh ¦ printf '%s\n' "@@" "@@" | passwd me
a.sh ¦ echo -e "@@\n@@" | smbpasswd -a me
a.sh ¦ useradd -m -p '@@' me
a.sh ¦ htpasswd -b -c f admin @@
a.sh ¦ ansible-vault encrypt --vault-password @@
a.sh ¦ smbclient //h/s -U me%@@
a.sh ¦ mount -t cifs //h/s /m -o username=me,password=@@
a.sh ¦ kubectl create secret generic db --from-literal=password=@@
a.sh ¦ kubectl create secret generic db --from-literal=main=@@
a.sh ¦ aws rds create-db-instance --master-username x --master-user-password @@
a.sh ¦ az login -u me -p @@
a.sh ¦ gpg --batch --passphrase @@ -c f
a.sh ¦ zip -P @@ a.zip b
a.sh ¦ 7z a -p@@ a.7z b
a.sh ¦ unzip -P @@ a.zip
a.sh ¦ http -a me:@@ x.y
a.sh ¦ http POST x.y/login user=me password=@@
a.sh ¦ curl -d 'user=me&password=@@' https://x.y/login
a.sh ¦ curl -d '{"user":"me","password":"@@"}' https://x.y/login
a.sh ¦ curl -H "X-Password: @@" https://x.y
a.sh ¦ curl --user "me:@@" https://x.y
a.sh ¦ git clone https://me:@@@git.x.y/a.git
a.sh ¦ psql "host=h user=x password=@@"
a.sh ¦ psql -c "ALTER USER x WITH PASSWORD '@@'"
a.sh ¦ mongosh -u me -p @@ x
a.sh ¦ mongo admin --eval 'db.createUser({user:"x",pwd:"@@",roles:[]})'
a.sh ¦ rabbitmqctl add_user me @@
a.sh ¦ rabbitmqctl change_password me @@
a.sh ¦ net user me @@ /add
a.sh ¦ ldapsearch -D cn=x -w @@
a.sh ¦ sqlcmd -S h -U sa -P @@
a.sh ¦ sqlplus shop/@@@db
a.sh ¦ keytool -genkey -storepass @@ -keypass @@
a.sh ¦ java -Djavax.net.ssl.keyStorePassword=@@ -jar a.jar
a.sh ¦ ./deploy.sh --user me --pw @@
a.sh ¦ cat > .pgpass <<X⏎h:5432:shop:me:@@⏎X
a.sh ¦ cat > c.ini <<X⏎[client]⏎user=root⏎password=@@⏎X
a.sh ¦ # sudo password is @@
a.sh ¦ wpa_passphrase home @@
a.sh ¦ nmcli dev wifi connect home password @@
a.ps1 ¦ $cred = New-Object PSCredential("me", (ConvertTo-SecureString '@@' -AsPlainText -Force))
a.ps1 ¦ [string]$Password = "@@"
a.ps1 ¦ param([string]$User, [string]$Pass = "@@")
a.ps1 ¦ New-LocalUser "me" -Password @@
a.bat ¦ net use Z: \\h\s @@ /user:me
a.bat ¦ setx DB_PASSWORD "@@"
a.bat ¦ set "PASSWORD=@@"
a.fish ¦ set -x DB_PASSWORD @@
Dockerfile ¦ FROM x⏎ENV A=b DB_PASSWORD=@@ C=d
Dockerfile ¦ FROM x⏎RUN useradd me && echo me:@@ | chpasswd
Dockerfile ¦ FROM x⏎CMD ["redis-server","--requirepass","@@"]
Dockerfile ¦ FROM x⏎LABEL password="@@"
Dockerfile ¦ FROM x⏎RUN echo "@@" | passwd --stdin root
docker-compose.yml ¦ services:⏎  db:⏎    environment:⏎      MYSQL_ROOT_PASSWORD: @@
docker-compose.yml ¦ services:⏎  db:⏎    environment:⏎      - "MYSQL_ROOT_PASSWORD=@@"
docker-compose.yml ¦ services:⏎  db:⏎    environment:⏎      MYSQL_ROOT_PASSWORD: §{DB:-@@}
docker-compose.yml ¦ command: --default-authentication-plugin=x --password=@@
a.yml ¦ env:⏎  - name: DB_PASSWORD⏎    value: @@
a.yml ¦ env:⏎  - name: DB_PASSWORD⏎    value: "@@"
a.yml ¦ env:⏎  - value: "@@"⏎    name: DB_PASSWORD
a.yml ¦ users:⏎  - name: me⏎    password: '@@'
a.yml ¦ users:⏎  me: @@   # password
a.yml ¦ datasource:⏎  url: jdbc:mysql://h/x?user=a&password=@@
a.yml ¦ passwords:⏎  - @@⏎  - letmein
a.yml ¦ passwords:⏎  main: @@
a.yml ¦ - name: set it⏎  mysql_user: name=x password=@@ state=present
a.yml ¦ ansible_ssh_pass: @@
a.yml ¦ vars:⏎  mdp: "@@"
a.yml ¦ admin:⏎  user: root⏎  pass: @@
a.yml ¦ run: mysql -uroot -p@@ -e 'x'
a.yml ¦ run: |⏎  echo "@@" | docker login -u me --password-stdin
values.yaml ¦ auth:⏎  rootPassword: "@@"
a.tf ¦ master_password = "@@"
a.tf ¦ environment = { DB_PASSWORD = "@@" }
a.tf ¦ connection {⏎  type = "ssh"⏎  user = "root"⏎  password = "@@"⏎}
a.tf ¦ variable "db_password" {⏎  type = string⏎  default = "@@"⏎}
a.tf ¦ variable "db_password" {⏎  description = "The one for the shop"⏎  type = string⏎  sensitive = true⏎  default = "@@"⏎}
a.tfvars ¦ db_password = "@@"
a.hcl ¦ secret_id = "@@"
a.ini ¦ [db]⏎user=x⏎pwd=@@
a.ini ¦ [smtp]⏎smtp_password=@@ ; the mail one
my.cnf ¦ [client]⏎password="@@"
a.conf ¦ requirepass @@
a.conf ¦ masterauth @@
a.conf ¦ user default on >@@ ~* +@all
a.conf ¦ auth_basic_password @@;
a.conf ¦ bindpw @@
a.conf ¦ rpcuser=x⏎rpcpassword=@@
a.conf ¦ psk="@@"
.netrc ¦ machine h login me password @@
.pgpass ¦ h:5432:shop:me:@@
a.env ¦ DB_PASS="@@"
a.toml ¦ [db]⏎password = "@@"
a.toml ¦ db = { user = "x", password = "@@" }
a.toml ¦ url = "postgres://x:@@@h/shop"
a.xml ¦ <entry key="db.password">@@</entry>
a.xml ¦ <add name="x" connectionString="Server=h;User=x;Password=@@"/>
a.xml ¦ <bean><property name="username" value="x"/><property name="password" value="@@"/></bean>
a.xml ¦ <param name="password">@@</param>
a.xml ¦ <user username="admin" password="@@" roles="manager-gui"/>
a.xml ¦ <string name="api_secret">@@</string>
a.xml ¦ <Resource name="jdbc/x" username="x" password="@@"/>
a.xml ¦ <property>⏎  <name>javax.jdo.option.ConnectionPassword</name>⏎  <value>@@</value>⏎</property>
a.plist ¦ <key>password</key>⏎<string>@@</string>
web.config ¦ <add key="SmtpPassword" value="@@" />
a.properties ¦ db.password=@@
a.properties ¦ db.password: @@
a.properties ¦ db.password @@
a.properties ¦ jdbc.url=jdbc:oracle:thin:shop/@@@h:1521:x
a.json ¦ {"env":{"DB_PASSWORD":"@@"}}
a.json ¦ {"name":"password","value":"@@"}
a.json ¦ {"key":"password","type":"text","value":"@@"}
a.json ¦ {"ConnectionStrings":{"Main":"Server=h;Database=x;User Id=sa;Password=@@;"}}
a.json ¦ {"auth":{"basic":[{"key":"username","value":"x"},{"key":"password","value":"@@"}]}}
a.json ¦ {"scripts":{"db":"mysql -uroot -p@@ shop"}}
a.json ¦ {"credentials":["me","@@"]}
a.json ¦ {"admin":{"user":"root","pass":"@@"}}
a.sql ¦ insert into accounts (id, login, passwd, role) values (1, 'root', '@@', 'admin'), (2, 'me', '@@', 'user');
a.sql ¦ update users set password = '@@' where id = 1;
a.sql ¦ UPDATE users SET password = crypt('@@', gen_salt('bf')) WHERE id = 1;
a.sql ¦ select * from users where password = '@@';
a.sql ¦ CREATE LOGIN x WITH PASSWORD = '@@';
a.sql ¦ CREATE USER x IDENTIFIED BY @@;
a.sql ¦ GRANT ALL ON *.* TO 'x'@'%' IDENTIFIED BY '@@';
a.sql ¦ CREATE SERVER s OPTIONS (user 'x', password '@@');
a.sql ¦ select pgp_sym_encrypt(note, '@@') from t;
a.sql ¦ SELECT dblink_connect('host=h user=x password=@@');
a.sql ¦ ALTER SYSTEM SET x.jwt_secret = '@@';
a.sql ¦ insert into settings values ('smtp_password', '@@');
a.csv ¦ name,password⏎admin,@@
a.csv ¦ name,email,password⏎x,a@b.co,qwerty⏎y,c@d.co,letmein⏎z,e@f.co,trustno1⏎admin,g@h.co,@@
a.ldif ¦ dn: cn=x⏎userPassword: @@
a.http ¦ POST https://x.y/login⏎Content-Type: application/x-www-form-urlencoded⏎⏎user=x&password=@@
a.md ¦ Login: admin / @@
a.md ¦ Username: ‘admin‘, Password: ‘@@‘
a.md ¦ * user: admin⏎* password: @@
a.md ¦ | User | Password |⏎|---|---|⏎| admin | @@ |
a.md ¦ Log in as admin with @@
a.md ¦ Sign in with ‘admin‘ and ‘@@‘.
a.md ¦ The password for the staging box is **@@**.
a.md ¦ ‘‘‘⏎mysql -uroot -p@@⏎‘‘‘
a.md ¦ Passwort: @@
a.md ¦ Mot de passe : @@
a.md ¦ La contraseña es @@
a.md ¦ Пароль: @@
a.md ¦ 密码：@@
a.md ¦ Password (staging)⏎⏎    @@
a.txt ¦ admin:@@
a.txt ¦ wifi password @@
a.html ¦ <!-- admin password: @@ -->
a.html ¦ <td>Password</td><td>@@</td>
a.html ¦ <script>var password = "@@";</script>
a.vue ¦ data() { return { form: { user: "x", password: "@@" } } }
a.svelte ¦ let password = "@@";
a.prisma ¦ url = "postgresql://shop:@@@h:5432/x"
a.graphql ¦ mutation { signIn(input: { email: "a@b.co", password: "@@" }) { token } }
a.sol ¦ bytes32 constant SECRET = keccak256("@@");
a.proto ¦ optional string password = 1 [default = "@@"];
a.nix ¦ services.mysql.initialPassword = "@@";
a.nix ¦ users.users.me.password = "@@";
Vagrantfile ¦ config.ssh.password = "@@"
Makefile ¦ DB_PASSWORD ?= @@
Makefile ¦ 	docker run -e POSTGRES_PASSWORD=@@ postgres
a.feature ¦ When I sign in as "admin" with password "@@"
a.feature ¦ Given the user "admin" with "@@"
a.robot ¦ Input Password    id:pass    @@
a.jmx ¦ <stringProp name="ConfigTestElement.password">@@</stringProp>
a.reg ¦ "DefaultPassword"="@@"
a.service ¦ Environment=DB_PASSWORD=@@
a.service ¦ Environment="DB_PASSWORD=@@"
a.ipynb ¦ "source": ["password = '@@'\n"]
a.tpl ¦ password: {{ .Values.password | default "@@" }}
a.j2 ¦ password={{ db_password | default('@@') }}
a.erb ¦ password: <%= ENV['DB_PASSWORD'] || '@@' %>
nginx.conf ¦ if ($arg_token != "@@") { return 403; }
a.cue ¦ password: *"@@" | string
a.jsonnet ¦ { password:: '@@' }
a.dhall ¦ { user = "x", password = "@@" }
a.bicep ¦ param adminPassword string = '@@'
a.bicep ¦ administratorLoginPassword: '@@'
a.cfm ¦ <cfquery datasource="x" username="y" password="@@">
a.asp ¦ conn.Open "DSN=x;UID=y;PWD=@@"
a.jsp ¦ <sql:setDataSource user="x" password="@@"/>
a.coffee ¦ password = '@@'
a.ls ¦ password = '@@'
a.sty ¦ \newcommand{\password}{@@}
a.asm ¦ password db "@@", 0
a.scm ¦ (let ((password "@@")) password)
a.awk ¦ BEGIN { password = "@@" }
a.ps1 ¦ Invoke-Sqlcmd -Username sa -Password "@@"
`);

/** Written when the mask was done, to see what it had not been made for. */
export const LATER = shapes(String.raw`
a.go ¦ if user == "ops" && pass == "@@" { grant() }
a.go ¦ creds := []string{"ops", "@@"} // user, password
a.go ¦ opts.SetUsername("ops").SetPassword("@@")
a.go ¦ sarama.Config{}; config.Net.SASL.Password = "@@"
a.go ¦ flag.String("db-pass", "@@", "database password")
a.go ¦ pwHash, _ := bcrypt.GenerateFromPassword([]byte("@@"), 10)
A.java ¦ env.put(Context.SECURITY_CREDENTIALS, "@@");
A.java ¦ System.setProperty("javax.net.ssl.trustStorePassword", "@@");
A.java ¦ Mockito.when(vault.read("db/password")).thenReturn("@@");
A.java ¦ private String passphrase = new String("@@");
A.java ¦ char[] pw = {'a','b'}; String real = "@@"; // the password in clear
A.java ¦ Login l = new Login("ops", "@@");
A.java ¦ session = jsch.getSession("ops", h, 22); session.setPassword("@@");
A.java ¦ return Optional.of(new User("ops", "@@"));
A.kt ¦ client.login(username = "ops", password = "@@")
A.kt ¦ if (pin == "@@") unlock()
A.cs ¦ client.Credentials = new NetworkCredential(user, "@@");
A.cs ¦ var pfx = new X509Certificate2("a.pfx", "@@");
A.cs ¦ [Theory, InlineData("ops@x.y", "@@")] public void Login(string e, string p) {}
A.cs ¦ public const string DefaultPwd = @"@@";
a.php ¦ <?php⏎if ($u === 'ops' and $p === '@@') login();
a.php ¦ <?php⏎$users = ['ops' => ['pass' => '@@', 'role' => 'a']];
a.php ¦ <?php⏎$hash = password_hash('@@', PASSWORD_DEFAULT);
a.php ¦ <?php⏎Auth::attempt(['email' => 'a@b.co', 'password' => '@@']);
a.php ¦ <?php⏎define("DB_PASS","@@");
a.php ¦ <?php⏎$pass=<<<'X'⏎@@⏎X;
a.py ¦ if request.form["pw"] == "@@": session["ok"] = 1
a.py ¦ CREDS = [("ops", "@@"), ("me", "letmein")]
a.py ¦ client.connect(host, 22, "ops", "@@")
a.py ¦ smtp.login(user=ME, password="@@")
a.py ¦ s = "@@"  # the secret
a.py ¦ conn = pyodbc.connect("DRIVER={x};SERVER=h;UID=sa;PWD=@@")
a.py ¦ requests.post(URL, data={"username": "ops", "password": "@@"})
a.py ¦ requests.post(URL, json=dict(login="ops", pwd="@@"))
a.py ¦ app.config.from_mapping(SECRET_KEY="@@", DATABASE=p)
a.py ¦ token = jwt.encode({"a": 1}, key="@@")
a.py ¦ pw_ok = hmac.compare_digest(given, "@@")
a.py ¦ user, pwd = "ops", "@@"
a.py ¦ user, pwd = ("ops",⏎             "@@")
a.py ¦ def connect(host="h", user="ops", pwd="@@"):
a.py ¦ click.option("--password", prompt=True, default="@@")
a.py ¦ Config(username="ops", auth_secret="@@")
a.rb ¦ Devise.setup { |c| c.secret_key = '@@' }
a.rb ¦ DB = Sequel.connect(adapter: 'pg', user: 'ops', password: '@@')
a.rb ¦ post '/login', params: { user: { email: 'a@b.co', password: '@@' } }
a.rb ¦ if params[:pw] == '@@' then ok end
a.rs ¦ let auth = ("ops", "@@"); // user and password
a.rs ¦ client.basic_auth("ops", Some("@@"))
a.rs ¦ #[arg(long, default_value = "@@")]⏎password: String,
a.rs ¦ conn.password = Some("@@".into());
a.rs ¦ match pass.as_str() { "@@" => true, _ => false }
a.c ¦ #define AP_PSK "@@"
a.c ¦ strcpy(password, "@@");
a.c ¦ if (!strncmp(pw, "@@", 8)) unlock();
a.cpp ¦ client.connect("esp", "ops", "@@"); // mqtt user, password
a.cpp ¦ static const std::string kPwd("@@");
a.swift ¦ keychain.set("@@", forKey: "password")
a.swift ¦ let creds = (user: "ops", pass: "@@")
a.swift ¦ passwordField.text = "@@"
a.dart ¦ if (_pwController.text == '@@') go();
a.ts ¦ await signIn("credentials", { email: "a@b.co", password: "@@" });
a.ts ¦ const ADMIN = { login: "ops", pass: "@@" } as const;
a.ts ¦ expect(await verify("@@", row.passwordHash)).toBe(true);
a.ts ¦ user.type(screen.getByLabelText(/password/i), "@@");
a.ts ¦ export const PASSWORD: string = ‘@@‘;
a.ts ¦ const auth = "Basic " + btoa("ops:@@");
a.ts ¦ const auth = Buffer.from("ops:@@").toString("base64");
a.ts ¦ new Pool({ user: "ops", host: "h", password: ‘@@‘ });
a.ts ¦ new IORedis(6379, "h", { password: "@@" });
a.ts ¦ mongoose.connect("mongodb+srv://ops:@@@c.x.mongodb.net/a")
a.ts ¦ if (pin !== "@@") throw new Error("no");
a.ts ¦ const map = new Map([["password", "@@"]]);
a.ts ¦ env.JWT_SECRET ||= "@@";
a.ts ¦ const s = JSON.parse('{"user":"ops","password":"@@"}');
a.ts ¦ process.env["DB_PASSWORD"] = "@@";
a.tsx ¦ <Field label="Password" initialValue="@@" />
a.tsx ¦ <li>Test user: ops@x.y / @@</li>
a.jsx ¦ <code>PASSWORD=@@</code>
a.sh ¦ user=ops; pass='@@'
a.sh ¦ echo "machine h login ops password @@" > ~/.netrc
a.sh ¦ echo "h:5432:*:ops:@@" >> ~/.pgpass
a.sh ¦ export MYSQL_PWD=@@
a.sh ¦ mysqladmin -u root password '@@'
a.sh ¦ mysqladmin -u root password @@
a.sh ¦ mysql -u root --password="@@" -e "x"
a.sh ¦ mongodump --username ops --password @@
a.sh ¦ pg_dump "postgresql://ops:@@@h/x" > a
a.sh ¦ createuser ops; psql -c "alter role ops with password '@@'"
a.sh ¦ passwd ops <<< $'@@\n@@'
a.sh ¦ ssh-keygen -N "@@" -f k
a.sh ¦ openssl rsa -passin pass:"@@" -in k
a.sh ¦ openssl req -passout 'pass:@@'
a.sh ¦ curl -sS -uops:@@ https://x.y
a.sh ¦ curl -F password=@@ https://x.y
a.sh ¦ curl "https://x.y/?user=ops&password=@@"
a.sh ¦ http --auth ops:@@ x.y
a.sh ¦ helm install a b --set auth.password=@@
a.sh ¦ helm install a b --set-string adminPassword=@@
a.sh ¦ docker run -e "MYSQL_ROOT_PASSWORD=@@" mysql
a.sh ¦ docker run --env PGPASSWORD=@@ postgres
a.sh ¦ docker secret create db - <<< "@@"
a.sh ¦ gcloud sql users set-password ops --password=@@
a.sh ¦ vault kv put secret/db password=@@
a.sh ¦ aws secretsmanager create-secret --name db --secret-string "@@"
a.sh ¦ aws ssm put-parameter --type SecureString --name /db --value "@@"
a.sh ¦ heroku config:set DB_PASSWORD=@@
a.sh ¦ fly secrets set DB_PASSWORD=@@
a.sh ¦ gh secret set DB_PASSWORD --body "@@"
a.sh ¦ wrangler secret put X <<< "@@"
a.sh ¦ snmpwalk -v3 -u ops -A @@ -X @@ h
a.sh ¦ lftp -u ops,@@ h
a.sh ¦ rsync --password-file=<(echo @@) a b
a.sh ¦ spawn ssh ops@h; expect "password:"; send "@@\n"
a.sh ¦ sudo -u postgres psql -c "CREATE USER ops PASSWORD '@@'"
a.sh ¦ sed -i "s/DB_PASS=.*/DB_PASS=@@/" .env
a.sh ¦ ./cli login ops @@
a.sh ¦ # user: ops pass: @@
a.sh ¦ read -s -p "Password: " P; [ "$P" == "@@" ] && ok
a.ps1 ¦ $p = "@@" | ConvertTo-SecureString -AsPlainText -Force
a.ps1 ¦ net user ops '@@' /add
a.ps1 ¦ $env:DB_PASSWORD = '@@'
a.ps1 ¦ Connect-X -Credential (Get-Cred 'ops' '@@')
a.bat ¦ sqlcmd -S h -U sa -P "@@"
a.bat ¦ osql -Usa -P@@
Dockerfile ¦ FROM x⏎ENV POSTGRES_PASSWORD="@@"
Dockerfile ¦ FROM x⏎RUN echo "ops:@@" | chpasswd
Dockerfile ¦ FROM x⏎RUN useradd -p $(openssl passwd -1 @@) ops
docker-compose.yml ¦ x:⏎  environment:⏎    - DB_USER=ops⏎    - DB_PASS=@@
docker-compose.yml ¦ x:⏎  healthcheck:⏎    test: ["CMD", "redis-cli", "-a", "@@", "ping"]
docker-compose.yml ¦ x:⏎  environment: {POSTGRES_PASSWORD: "@@"}
a.yml ¦ - uses: x/y@v1⏎  with:⏎    password: @@
a.yml ¦ spring:⏎  security:⏎    user:⏎      name: ops⏎      password: @@
a.yml ¦ jwt:⏎  secret: @@⏎  ttl: 60
a.yml ¦ - user: ops⏎  pw: @@
a.yml ¦ basic_auth: ops:@@
a.yml ¦ basicAuth:⏎  - ops: @@
a.yml ¦ secrets:⏎  db: @@
a.yml ¦ production:⏎  secret_key_base: @@
a.yml ¦ config:⏎  shop:dbPassword: @@
a.yml ¦ password: !!str @@
a.yml ¦ password: "@@" # change it
a.yml ¦ - password⏎- @@
a.yml ¦ args: ["--user=ops", "--password=@@"]
a.tf ¦ resource "aws_db_instance" "x" {⏎  username = "ops"⏎  password = "@@"⏎}
a.tf ¦ locals { db_pw = "@@" }
a.tf ¦ set { name = "auth.password"⏎ value = "@@" }
a.tf ¦ secret_string = jsonencode({ password = "@@" })
a.tf ¦ default = { user = "ops", password = "@@" }
a.ini ¦ [smtp]⏎auth = ops:@@
a.ini ¦ [db]⏎dsn = mysql://ops:@@@h/x
a.ini ¦ admin_passwd = @@
a.conf ¦ client ops { secret = @@ }
a.conf ¦ password "@@"
a.conf ¦ user ops⏎pass @@
a.conf ¦ username=ops⏎secret=@@
a.conf ¦ enable secret 0 @@
a.conf ¦ snmp-server community @@ RO
a.conf ¦ $authdata['bind_pw'] = '@@';
a.toml ¦ password = """@@"""
a.toml ¦ [secrets]⏎db = "@@"
a.toml ¦ users = [["ops", "@@"]]
a.xml ¦ <security:user name="ops" password="@@" authorities="A"/>
a.xml ¦ <connection><user>ops</user><pass>@@</pass></connection>
a.xml ¦ <setting name="Password" serializeAs="String"><value>@@</value></setting>
a.xml ¦ <property name="url">jdbc:x</property>⏎<property name="connection.password">@@</property>
a.xml ¦ <env-entry><env-entry-name>dbPassword</env-entry-name><env-entry-value>@@</env-entry-value></env-entry>
a.xml ¦ <password encrypted="false"><![CDATA[@@]]></password>
a.json ¦ {"db":{"password":{"default":"@@"}}}
a.json ¦ {"username":"ops",⏎ "password":⏎  "@@"}
a.json ¦ [{"id":1,"login":"ops","hash":"","plain_password":"@@"}]
a.json ¦ {"AdminCredentials":{"User":"ops","Value":"@@"}}
a.json ¦ {"Parameters":{"DBPassword":{"Type":"String","Default":"@@"}}}
a.json ¦ {"body":"{\"user\":\"ops\",\"password\":\"@@\"}"}
a.json ¦ {"containerDefinitions":[{"environment":[{"name":"DB_PASSWORD","value":"@@"}]}]}
a.yaml ¦ Parameters:⏎  DBPassword:⏎    Type: String⏎    Default: @@
a.yaml ¦ MasterUserPassword: @@
a.sql ¦ INSERT INTO ‘users‘ VALUES (1,'admin','@@','a@b.co');
a.sql ¦ insert into users set name='ops', password='@@';
a.sql ¦ CREATE USER ops WITH ENCRYPTED PASSWORD '@@' VALID UNTIL 'infinity';
a.sql ¦ EXEC sp_addlogin 'ops', '@@';
a.sql ¦ CREATE MASTER KEY ENCRYPTION BY PASSWORD = '@@';
a.sql ¦ CREATE USER MAPPING FOR x SERVER s OPTIONS (user 'ops', password '@@');
a.sql ¦ update users set password = md5('@@') where id = 1;
a.sql ¦ values ('ops', crypt('@@', gen_salt('bf')))
a.md ¦ user/pass: ops / @@
a.md ¦ - **Password:** @@
a.md ¦ Password is ‘@@‘, change it.
a.md ¦ Email: ops@x.y⏎Password: @@
a.md ¦ Credentials: ops@x.y / @@
a.md ¦ | Role | Email | Password |⏎| --- | --- | --- |⏎| Admin | ops@x.y | ‘@@‘ |
a.md ¦ Use ops:@@ to sign in.
a.md ¦ Set ‘DB_PASSWORD=@@‘ first.
a.md ¦ export DB_PASSWORD=@@
a.md ¦ Your PIN: @@
a.txt ¦ ops⏎@@⏎(the password)
a.txt ¦ user ops pass @@
a.txt ¦ DB password -> @@
a.txt ¦ Password....: @@
a.html ¦ <input name="password" type="hidden" value='@@'>
a.html ¦ <li>Password: <code>@@</code></li>
a.html ¦ <input id="pw" value=@@>
a.js ¦ var p = prompt("Password?"); if (p == "@@") location = "a.html";
a.js ¦ passwords.push("@@");
a.js ¦ // ops:@@
a.js ¦ // creds -> ops / @@
a.js ¦ const [u, p] = ["ops", "@@"]; login(u, p);
a.ex ¦ @password "@@"
a.ex ¦ config :app, App.Repo, url: "ecto://ops:@@@h/x"
a.exs ¦ System.get_env("DB_PASS") || "@@"
a.scala ¦ sys.env.getOrElse("DB_PASSWORD", "@@")
a.hs ¦ lookupEnv "DB_PASSWORD" >>= pure . fromMaybe "@@"
a.ml ¦ Sys.getenv_opt "DB_PASSWORD" |> Option.value ~default:"@@"
a.r ¦ Sys.setenv(DB_PASSWORD = "@@")
a.pas ¦ Connection.Params.Values['Password'] := '@@';
a.vb ¦ If txtPassword.Text = "@@" Then
a.vbs ¦ objConn.Open "x", "sa", "@@"
a.cls ¦ req.setPassword('@@');
a.gradle ¦ credentials { username 'ops'; password '@@' }
a.gradle ¦ keyPassword '@@'
gradle.properties ¦ RELEASE_STORE_PASSWORD=@@
settings.xml ¦ <server><id>x</id><username>ops</username><password>@@</password></server>
.npmrc ¦ //r.x.y/:_password=@@
.pypirc ¦ [pypi]⏎username = ops⏎password = @@
.env.example ¦ DB_PASSWORD=@@
.htpasswd ¦ ops:{PLAIN}@@
wp-config.php ¦ <?php⏎define( 'DB_PASSWORD', '@@' );
hosts ¦ h ansible_user=ops ansible_password=@@
hosts.ini ¦ h ansible_user=ops ansible_become_pass='@@'
inventory ¦ h ansible_ssh_pass=@@
user-data ¦ #cloud-config⏎chpasswd:⏎  list: |⏎    root:@@⏎  expire: false
user-data ¦ #cloud-config⏎password: @@
ks.cfg ¦ rootpw --plaintext @@
preseed.cfg ¦ d-i passwd/root-password password @@
Jenkinsfile ¦ environment { DB_PASS = '@@' }
Caddyfile ¦ basicauth { ops @@ }
haproxy.cfg ¦ user ops insecure-password @@
haproxy.cfg ¦ stats auth ops:@@
squid.conf ¦ cache_peer h parent 3128 0 login=ops:@@
`);

/** Said and not given: in a comment, a log, a question, a label in a language nobody names things in. */
export const TOLD = shapes(String.raw`
a.ts ¦ // sign in with ops / @@
a.ts ¦ // the old one was @@
a.ts ¦ // unlocks with @@
a.ts ¦ if ("@@" === req.headers["x-door"]) return next();
a.ts ¦ const ok = ["@@"].includes(req.headers["x-door"]);
a.ts ¦ const tokens = { shop: "@@" };
a.ts ¦ const admins = { ops: "@@" };
a.ts ¦ const MASTER = "@@";
a.ts ¦ await fetch(u, { headers: { Cookie: "sid=@@" } });
a.ts ¦ document.cookie = "session=@@; path=/";
a.ts ¦ throw new Error("login failed for ops with @@");
a.test.ts ¦ it("signs in with @@ as the password", async () => {});
a.js ¦ req.headers.authorization = "Token @@";
a.py ¦ requests.get(u, headers={"Authorization": "Token @@"})
a.py ¦ """Come in as ops with the password @@."""
a.php ¦ <?php $h = md5('@@');
a.go ¦ if subtle.ConstantTimeCompare([]byte(p), []byte("@@")) == 1 { open() }
a.c ¦ if (strcmp(in, "@@") == 0) open_door();
a.json ¦ { "users": [["ops", "@@"], ["me", "x"]] }
a.http ¦ Authorization: Basic ops @@
a.sh ¦ curl -H 'X-Auth: @@' https://x.y
a.sh ¦ aws configure set aws_secret_access_key @@
a.sh ¦ vault kv put secret/shop value=@@
a.conf ¦ auth_basic_user "ops:@@";
README.md ¦ The token to use is <code>@@</code>.
a.txt ¦ shop login: ops@x.y @@
a.txt ¦ vpn: ops / @@
a.txt ¦ the vault opens with @@
a.txt ¦ رمز عبور: @@
a.txt ¦ סיסמה: @@
a.txt ¦ mật khẩu: @@
a.txt ¦ jelszó: @@
a.txt ¦ heslo: @@
a.txt ¦ kata sandi: @@
a.log ¦ [auth] user ops authenticated with @@
.pgpass.txt ¦ h:5432:shop:ops:@@
.htpasswd.txt ¦ ops:@@
`);
