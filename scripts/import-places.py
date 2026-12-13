"""Build the local search index from the GeoNames Morocco country extract (CC BY 4.0)."""
import gzip
import io
import json
from pathlib import Path
import sys
from urllib.request import urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://download.geonames.org/export/dump/"
CODES = {"PPL", "PPLA", "PPLA2", "PPLA3", "PPLA4", "PPLC", "PPLL", "PPLR", "PPLF"}


def load_input(index, file):
    if len(sys.argv) > index:
        return Path(sys.argv[index]).read_bytes()
    with urlopen(BASE + file, timeout=45) as response:
        return response.read()


def main():
    admin = {}
    for line in load_input(2, "admin1CodesASCII.txt").decode().splitlines():
        code, name, *_ = line.split("\t")
        if code.startswith("MA."):
            admin[code[3:]] = name
    records = []
    archive = ZipFile(io.BytesIO(load_input(1, "MA.zip")))
    for line in archive.read("MA.txt").decode().splitlines():
        r = line.split("\t")
        if r[8] != "MA" or r[6] != "P" or r[7] not in CODES:
            continue
        aliases = list(dict.fromkeys(n for n in [r[2], *r[3].split(",")] if n and n != r[1]))
        records.append([int(r[0]), r[1], r[10], float(r[4]), float(r[5]), int(r[14] or 0), aliases])
    records.sort(key=lambda r: (-r[5], r[0]))
    if len(records) < 1000:
        raise ValueError("Incomplete Morocco extract")
    output = ROOT / "data" / "morocco-places.json.gz"
    output.parent.mkdir(exist_ok=True)
    data = json.dumps({"regions": admin, "records": records}, ensure_ascii=False, separators=(",", ":"))
    output.write_bytes(gzip.compress(data.encode(), mtime=0))
    print(f"Imported {len(records):,} populated places from GeoNames.")


if __name__ == "__main__":
    main()

