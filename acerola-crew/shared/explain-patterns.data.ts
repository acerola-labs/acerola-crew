// Program-name and text patterns the command explanations recognize.

/** Package managers (npm, pnpm, yarn, bun). */
export const PACKAGE_MANAGERS = /^(npm|pnpm|yarn|bun)$/;
/** Cloud command lines. */
export const CLOUD_PROGRAMS =
  /^(kubectl|helm|terraform|aws|gcloud|az|flyctl|fly|vercel|wrangler|netlify|railway|heroku|supabase|firebase)$/;
/** Database command lines. */
export const DATABASE_PROGRAMS = /^(psql|mysql|mariadb|sqlite3|redis-cli|mongosh|mongo|duckdb)$/;
/** Programs that only read or inspect (and do not change anything). */
export const READER_PROGRAMS =
  /^(ls|find|tree|fd|du|df|eza|exa|cat|head|tail|less|more|bat|nl|wc|strings|xxd|od|hexdump|column|sort|uniq|cut|grep|rg|egrep|fgrep|ag|ack|awk|gawk|jq|yq|diff|cmp|comm|which|whereis|type|stat|file|md5|md5sum|shasum|sha256sum|realpath|readlink|pwd|date|env|printenv|ps|pgrep|top|htop|jobs|lsof|uname|hostname|whoami|id|uptime|tput|echo|printf|test|\[|basename|dirname|seq|xargs|tee)$/;
/** SQL that destroys data. */
export const DESTROY_SQL =
  /\b(drop\s+(table|database|schema|index|view)|truncate\s+table|truncate\b|delete\s+from|alter\s+table\s+\S+\s+drop)\b/i;
/** SQL that writes data. */
export const WRITE_SQL = /\b(insert\s+into|update\s+\S+\s+set|alter\s+table|create\s+table)\b/i;
/** Mail command lines. */
export const EMAIL_PROGRAMS = /^(mail|mailx|sendmail|mutt|ssmtp|msmtp|swaks)$/;
/** Programs that write straight to the disk. */
export const DISK_PROGRAMS = /^(mkfs(\.\w+)?|diskutil|dd|fdisk|parted|shred|wipefs|format)$/;
/** Programs that turn the computer off. */
export const POWER_PROGRAMS = /^(shutdown|reboot|halt|poweroff)$/;
/** Shells that can run a script. */
export const SHELL_PROGRAMS = new Set(['bash', 'sh', 'zsh', 'fish', 'dash', 'ksh']);
/** Programs that download something. */
export const DOWNLOAD_PROGRAMS = /^(curl|wget|fetch)$/;
/** Interpreters that run what they are fed. */
export const PIPE_INTERPRETERS = /^(node|python3?|perl|ruby)$/;
