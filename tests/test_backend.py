import unittest
import json
import subprocess
import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(BASE_DIR, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import logic
from database import get_db_connection, init_db

class TestRuleOfThumbBackend(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        init_db()

    def test_match_error_to_docs(self):
        sample_error = "SyntaxError: Unexpected token < in JSON at position 0"
        match = logic.match_error_to_docs(sample_error, ["javascript", "python"])
        self.assertIn("reason", match)
        self.assertIn("slug", match)
        self.assertIn("doc_path", match)

    def test_database_tables(self):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table';")
        tables = [row["name"] for row in cursor.fetchall()]
        conn.close()

        required_tables = ["ai_logs", "coding_sessions", "typing_events", "error_reports", "tasks"]
        for table in required_tables:
            self.assertIn(table, tables, f"Expected table '{table}' to exist in SQLite database")

    def run_sidecar_cmd(self, *args):
        cmd = [sys.executable, os.path.join(BACKEND_DIR, "sidecar.py")] + list(args)
        proc = subprocess.run(cmd, cwd=BASE_DIR, capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, f"Sidecar command failed: {proc.stderr}")
        return json.loads(proc.stdout)

    def test_sidecar_rule_status(self):
        res = self.run_sidecar_cmd("rule_status")
        self.assertIn("ai_count", res)
        self.assertIn("coding_seconds", res)
        self.assertIn("keystroke_count", res)
        self.assertIn("decision", res)

    def test_sidecar_telemetry(self):
        rec_res = self.run_sidecar_cmd("telemetry_record", '{"key_count": 42, "source": "test_runner"}')
        self.assertEqual(rec_res.get("status"), "ok")

        stats_res = self.run_sidecar_cmd("telemetry_stats")
        self.assertIn("total_keystrokes", stats_res)
        self.assertGreaterEqual(stats_res["total_keystrokes"], 42)

    def test_sidecar_tasks_lifecycle(self):
        # 1. Add task
        add_res = self.run_sidecar_cmd("tasks_add", '{"title": "Test Automated Task", "detail": "Checking test suite", "source": "test"}')
        self.assertEqual(add_res.get("status"), "ok")
        task_id = add_res.get("id")
        self.assertIsNotNone(task_id)

        # 2. List tasks
        list_res = self.run_sidecar_cmd("tasks_list")
        self.assertIn("tasks", list_res)
        self.assertIsInstance(list_res["tasks"], list)
        self.assertTrue(any(t["id"] == task_id for t in list_res["tasks"]))

        # 3. Update task
        update_res = self.run_sidecar_cmd("tasks_update", json.dumps({"task_id": task_id, "status": "done"}))
        self.assertEqual(update_res.get("status"), "ok")

    def test_sidecar_errors_analyze(self):
        res = self.run_sidecar_cmd("errors_analyze", '{"error_text": "ReferenceError: window is not defined"}')
        self.assertEqual(res.get("status"), "ok")
        self.assertIn("match", res)

    def test_sidecar_git_status(self):
        res = self.run_sidecar_cmd("git_status")
        self.assertEqual(res.get("status"), "ok")
        self.assertIn("text", res)

    def test_sidecar_projects_list(self):
        res = self.run_sidecar_cmd("projects_list")
        self.assertIn("projects", res)
        self.assertIsInstance(res["projects"], list)

if __name__ == "__main__":
    unittest.main()
