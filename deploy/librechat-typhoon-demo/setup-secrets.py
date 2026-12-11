"""Create isolated demo credentials. Re-running preserves the demo account."""

import os
from pathlib import Path
from secrets import token_hex

path = Path(__file__).with_name(".env.demo")
try:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    print("Demo configuration already exists.")
else:
    db_password = token_hex(32)
    values = {
        "POSTGRES_USER": "kudemopg",
        "POSTGRES_PASSWORD": db_password,
        "POSTGRES_DB": "postgres",
        "MONGO_URI": f"mongodb://kudemopg:{db_password}@store:27017/LibreChat",
        "JWT_SECRET": token_hex(32),
        "JWT_REFRESH_SECRET": token_hex(32),
        "CREDS_KEY": token_hex(32),
        "CREDS_IV": token_hex(16),
        "LOCAL_TYPHOON_KEY": token_hex(32),
    }
    with os.fdopen(fd, "w") as out:
        out.writelines(f"{key}={value}\n" for key, value in values.items())
    print("Created credentials for localhost demo.")
