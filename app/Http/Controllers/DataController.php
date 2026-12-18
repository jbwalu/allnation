<?php

namespace App\Http\Controllers;

use App\Support\Access;
use App\Support\ClientError;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

// Reads and changes records for the website's pages (public/js/anm-client.js).
// Every query is limited by the rules in App\Support\Access, and every change also passes the
// database triggers in database/sql/anm.sql.
class DataController extends Controller
{
    private const OPS = ['eq' => '=', 'neq' => '<>', 'gt' => '>', 'gte' => '>=', 'lt' => '<', 'lte' => '<='];

    private const MAX_ROWS = 10000;

    /** @var array<string, array<string, array{type: string, udt: string}>> */
    private array $columns = [];

    public function query(Request $request): JsonResponse
    {
        $q = $request->validate([
            'table' => 'required|string',
            'action' => 'required|in:select,insert,update,delete',
            'columns' => 'nullable|string|max:1000',
            'filters' => 'nullable|array|max:20',
            'filters.*.column' => 'required|string',
            'filters.*.op' => 'required|in:eq,neq,gt,gte,lt,lte,in,is,not_is',
            'filters.*.value' => 'present',
            'order' => 'nullable|array|max:5',
            'order.*.column' => 'required|string',
            'order.*.ascending' => 'boolean',
            'limit' => 'nullable|integer|min:1|max:'.self::MAX_ROWS,
            'single' => 'nullable|in:single,maybe',
            'count' => 'nullable|in:exact',
            'head' => 'boolean',
            'values' => 'nullable|array',
            'returning' => 'nullable|string|max:1000',
        ]);

        try {
            $table = $q['table'];
            if (! isset(Access::TABLES[$table])) {
                throw new ClientError("Could not find the table 'public.$table'.", 'PGRST205', 404);
            }

            return match ($q['action']) {
                'select' => $this->select($table, $q),
                'insert' => $this->insert($request, $table, $q),
                'update' => $this->update($request, $table, $q),
                'delete' => $this->delete($request, $table, $q),
            };
        } catch (ClientError $e) {
            return self::error($e->getMessage(), $e->sqlState, $e->status);
        } catch (QueryException $e) {
            return self::databaseError($e);
        }
    }

    // Staff action: turns a received offer into an item in stock.
    public function receiveOffer(Request $request): JsonResponse
    {
        $data = $request->validate(['p_offer' => 'required|uuid', 'p_location' => 'nullable|string|max:200']);
        if (! $request->user()) {
            return self::error('Please sign in.', '42501', 401);
        }

        try {
            $row = DB::selectOne(
                'select to_json(public.receive_offer(?::uuid, ?)) as r',
                [$data['p_offer'], $data['p_location'] ?? null],
            );

            return response()->json(['data' => json_decode($row->r, true), 'error' => null]);
        } catch (QueryException $e) {
            return self::databaseError($e);
        }
    }

    // ------------------------------------------------------------------ reading

    private function select(string $table, array $q): JsonResponse
    {
        $bindings = [];
        $where = $this->where($table, Access::rule($table, 'select'), $q['filters'] ?? [], $bindings);
        $count = null;
        if (($q['count'] ?? null) === 'exact') {
            $count = (int) DB::selectOne("select count(*) as n from public.\"$table\" as \"$table\" where $where", $bindings)->n;
        }
        if (! empty($q['head'])) {
            return response()->json(['data' => null, 'count' => $count, 'error' => null]);
        }

        $list = $this->selectList($table, $q['columns'] ?? '*');
        $order = [];
        foreach ($q['order'] ?? [] as $o) {
            $order[] = $this->col($table, $o['column']).(($o['ascending'] ?? true) ? ' asc' : ' desc');
        }
        $limit = $q['limit'] ?? self::MAX_ROWS;
        if (($q['single'] ?? null) !== null) {
            $limit = 2;
        }

        $sql = "select to_json(x)::text as r from public.\"$table\" as \"$table\" cross join lateral (select $list) x where $where"
            .($order ? ' order by '.implode(', ', $order) : '')
            ." limit $limit";
        $rows = array_map(fn ($row) => json_decode($row->r, true), DB::select($sql, $bindings));

        if (($q['single'] ?? null) !== null) {
            if (count($rows) > 1 || (count($rows) === 0 && $q['single'] === 'single')) {
                throw new ClientError('JSON object requested, multiple (or no) rows returned', 'PGRST116', 406);
            }

            return response()->json(['data' => $rows[0] ?? null, 'count' => $count, 'error' => null]);
        }

        return response()->json(['data' => $rows, 'count' => $count, 'error' => null]);
    }

    // Turns "id,title,items(ref,title),profiles(*)" into SQL, with linked records as nested objects.
    private function selectList(string $table, string $columns): string
    {
        $parts = [];
        foreach ($this->splitTop($columns) as $token) {
            if (preg_match('/^([a-z_]+)\((.*)\)$/s', $token, $m)) {
                $link = $m[1];
                $via = Access::LINKS[$table][$link] ?? null;
                if (! $via) {
                    throw new ClientError("Could not find a relationship between '$table' and '$link'.", 'PGRST200');
                }
                $inner = [];
                foreach ($this->splitTop($m[2]) as $c) {
                    $inner[] = $c === '*' ? "\"$link\".*" : $this->col($link, $c);
                }
                $rule = Access::rule($link, 'select');
                $parts[] = "(select to_json(e) from (select ".implode(', ', $inner)
                    ." from public.\"$link\" as \"$link\" where \"$link\".id = \"$table\".\"$via\" and $rule) e) as \"$link\"";
            } elseif ($token === '*') {
                $parts[] = "\"$table\".*";
            } else {
                $parts[] = $this->col($table, $token);
            }
        }
        if (! $parts) {
            throw new ClientError('Nothing to select.', 'PGRST100');
        }

        return implode(', ', $parts);
    }

    private function splitTop(string $s): array
    {
        $out = [];
        $depth = 0;
        $cur = '';
        foreach (str_split(preg_replace('/\s+/', '', $s)) as $ch) {
            if ($ch === '(') {
                $depth++;
            } elseif ($ch === ')') {
                $depth--;
            }
            if ($ch === ',' && $depth === 0) {
                $out[] = $cur;
                $cur = '';
            } else {
                $cur .= $ch;
            }
        }
        if ($depth !== 0) {
            throw new ClientError('Unbalanced brackets in the column list.', 'PGRST100');
        }
        if ($cur !== '') {
            $out[] = $cur;
        }

        return $out;
    }

    // ------------------------------------------------------------------ changing

    private function insert(Request $request, string $table, array $q): JsonResponse
    {
        $rule = $this->writeRule($request, $table, 'insert');
        $values = $q['values'] ?? [];
        $rows = array_is_list($values) ? $values : [$values];
        if (! $rows || count($rows) > 100) {
            throw new ClientError('Send between 1 and 100 records.', 'PGRST100');
        }

        $data = DB::transaction(function () use ($table, $rows, $rule, $q) {
            $keys = [];
            foreach ($rows as $row) {
                if (! is_array($row) || ! $row || array_is_list($row)) {
                    throw new ClientError('Each record must be an object.', 'PGRST100');
                }
                $cols = [];
                $vals = [];
                $bindings = [];
                foreach ($row as $name => $value) {
                    $cols[] = $this->col($table, $name, false);
                    $vals[] = $this->value($table, $name, $value, $bindings);
                }
                $key = Access::TABLES[$table]['key'];
                $sql = "insert into public.\"$table\" (".implode(', ', $cols).') values ('.implode(', ', $vals).") returning \"$key\" as k";
                $keys[] = DB::selectOne($sql, $bindings)->k;
            }
            $this->check($table, $rule, $keys);

            return $this->returning($table, $q, $keys);
        });

        return $this->changed($q, $data, 201);
    }

    private function update(Request $request, string $table, array $q): JsonResponse
    {
        $rule = $this->writeRule($request, $table, 'update');
        $values = $q['values'] ?? [];
        if (! $values || array_is_list($values)) {
            throw new ClientError('Nothing to change.', 'PGRST100');
        }
        $this->needsFilter($q);

        $data = DB::transaction(function () use ($table, $q, $values, $rule) {
            $bindings = [];
            $sets = [];
            foreach ($values as $name => $value) {
                $sets[] = $this->col($table, $name, false).' = '.$this->value($table, $name, $value, $bindings);
            }
            $where = $this->where($table, $rule, $q['filters'], $bindings);
            $key = Access::TABLES[$table]['key'];
            $sql = "update public.\"$table\" as \"$table\" set ".implode(', ', $sets)." where $where returning \"$table\".\"$key\" as k";
            $keys = array_map(fn ($r) => $r->k, DB::select($sql, $bindings));
            $this->check($table, $rule, $keys);

            return $this->returning($table, $q, $keys);
        });

        return $this->changed($q, $data);
    }

    // With .select() after a change, the changed records the account may read, as with a read.
    private function returning(string $table, array $q, array $keys): ?array
    {
        if (! isset($q['returning'])) {
            return null;
        }
        if (! $keys) {
            return [];
        }
        $key = Access::TABLES[$table]['key'];
        $list = $this->selectList($table, $q['returning'] ?: '*');
        $marks = implode(', ', array_fill(0, count($keys), '?'));
        $rows = DB::select(
            "select to_json(x)::text as r from public.\"$table\" as \"$table\" cross join lateral (select $list) x where \"$table\".\"$key\" in ($marks) and "
            .Access::rule($table, 'select'),
            $keys,
        );

        return array_map(fn ($row) => json_decode($row->r, true), $rows);
    }

    private function changed(array $q, ?array $rows, int $status = 200): JsonResponse
    {
        if ($rows !== null && ($q['single'] ?? null) !== null) {
            if (count($rows) > 1 || (count($rows) === 0 && $q['single'] === 'single')) {
                throw new ClientError('JSON object requested, multiple (or no) rows returned', 'PGRST116', 406);
            }
            $rows = $rows[0] ?? null;
        }

        return response()->json(['data' => $rows, 'error' => null], $status);
    }

    private function delete(Request $request, string $table, array $q): JsonResponse
    {
        $rule = $this->writeRule($request, $table, 'delete');
        $this->needsFilter($q);
        $bindings = [];
        $where = $this->where($table, $rule, $q['filters'], $bindings);
        DB::delete("delete from public.\"$table\" as \"$table\" where $where", $bindings);

        return response()->json(['data' => null, 'error' => null]);
    }

    private function writeRule(Request $request, string $table, string $action): string
    {
        $rule = Access::rule($table, $action);
        if (! $request->user() || $rule === null) {
            throw new ClientError("permission denied for table $table", '42501', 403);
        }

        return $rule;
    }

    private function needsFilter(array $q): void
    {
        if (empty($q['filters'])) {
            throw new ClientError('Say which records to change.', '21000');
        }
    }

    // After a change, every record touched must still be one this account may have.
    private function check(string $table, string $rule, array $keys): void
    {
        if (! $keys) {
            return;
        }
        $key = Access::TABLES[$table]['key'];
        $marks = implode(', ', array_fill(0, count($keys), '?'));
        $ok = (int) DB::selectOne(
            "select count(*) as n from public.\"$table\" as \"$table\" where \"$table\".\"$key\" in ($marks) and $rule",
            $keys,
        )->n;
        if ($ok !== count(array_unique($keys))) {
            throw new ClientError("new row violates row-level security policy for table \"$table\"", '42501', 403);
        }
    }

    // ------------------------------------------------------------------ helpers

    private function where(string $table, string $rule, array $filters, array &$bindings): string
    {
        $parts = [$rule];
        foreach ($filters as $f) {
            $col = $this->col($table, $f['column']);
            $value = $f['value'];
            $op = $f['op'];
            if ($op === 'in') {
                if (! is_array($value) || count($value) > 500) {
                    throw new ClientError('"in" needs a list of values.', 'PGRST100');
                }
                if (! $value) {
                    $parts[] = 'false';

                    continue;
                }
                $parts[] = "$col in (".implode(', ', array_fill(0, count($value), '?')).')';
                array_push($bindings, ...array_map(fn ($v) => $this->scalar($v), $value));
            } elseif ($op === 'is' || $op === 'not_is') {
                $word = match ($value) {
                    null, 'null' => 'null',
                    true, 'true' => 'true',
                    false, 'false' => 'false',
                    default => throw new ClientError('"is" takes null, true or false.', 'PGRST100'),
                };
                $parts[] = $op === 'is' ? "$col is $word" : "$col is not $word";
            } else {
                $parts[] = "$col ".self::OPS[$op].' ?';
                $bindings[] = $this->scalar($value);
            }
        }

        return implode(' and ', $parts);
    }

    private function scalar(mixed $v): mixed
    {
        if (is_array($v)) {
            throw new ClientError('A filter value must be a single value.', 'PGRST100');
        }

        return $v;
    }

    // The SQL for one value to save, with its binding.
    private function value(string $table, string $name, mixed $value, array &$bindings): string
    {
        $meta = $this->columns($table)[$name];
        if ($value === null) {
            return 'null';
        }
        if ($meta['type'] === 'ARRAY') {
            if (! is_array($value) || ! array_is_list($value)) {
                throw new ClientError("'$name' must be a list.", '22P02');
            }
            $bindings[] = json_encode(array_values($value));
            $elem = preg_replace('/[^a-z0-9_]/', '', ltrim($meta['udt'], '_'));

            return "array(select jsonb_array_elements_text(?::jsonb))::$elem"."[]";
        }
        if (in_array($meta['type'], ['json', 'jsonb'], true)) {
            $bindings[] = json_encode($value);

            return '?::jsonb';
        }
        if (is_array($value)) {
            throw new ClientError("'$name' must be a single value.", '22P02');
        }
        $bindings[] = is_bool($value) ? ($value ? 'true' : 'false') : $value;

        return '?';
    }

    private function col(string $table, string $name, bool $qualified = true): string
    {
        if (! isset($this->columns($table)[$name])) {
            throw new ClientError("Could not find the '$name' column of '$table'.", 'PGRST204');
        }

        return $qualified ? "\"$table\".\"$name\"" : "\"$name\"";
    }

    private function columns(string $table): array
    {
        if (! isset($this->columns[$table])) {
            $rows = DB::select(
                "select column_name, data_type, udt_name from information_schema.columns where table_schema = 'public' and table_name = ?",
                [$table],
            );
            foreach ($rows as $r) {
                $this->columns[$table][$r->column_name] = ['type' => $r->data_type, 'udt' => $r->udt_name];
            }
        }

        return $this->columns[$table] ?? [];
    }

    public static function error(string $message, string $code, int $status = 400): JsonResponse
    {
        return response()->json(['data' => null, 'error' => ['message' => $message, 'code' => $code]], $status);
    }

    // Shows the message a database rule raised ("Please agree to ...") without the SQL around it.
    public static function databaseError(QueryException $e): JsonResponse
    {
        $info = $e->errorInfo ?? [];
        $code = (string) ($info[0] ?? $e->getCode());
        $text = (string) ($info[2] ?? $e->getMessage());
        $text = preg_replace('/^ERROR:\s+/', '', strtok($text, "\n"));
        if (str_starts_with($code, '08') || $code === '' || str_starts_with($code, '57')) {
            report($e);
            $text = 'Something went wrong on our side. Please try again.';
        }

        return self::error($text, $code, str_starts_with($code, '42') ? 403 : 400);
    }
}
