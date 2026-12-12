import hashlib
import logging
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from app.models.schemas import CodeChunkOut, SymbolInfo

logger = logging.getLogger(__name__)

# Languages supported by bundled native Tree-sitter grammar wheels
AST_SUPPORTED_LANGUAGES = {
    "python",
    "javascript",
    "typescript",
    "tsx",
    "java",
    "c",
    "cpp",
    "go",
    "rust",
    "bash",
}

# AST node types mapped to normalized symbol kinds across supported languages
CLASS_NODE_TYPES = {
    "class_definition",
    "class_declaration",
    "class_specifier",
    "struct_specifier",
    "struct_item",
    "interface_declaration",
    "trait_item",
    "impl_item",
    "enum_declaration",
    "enum_specifier",
    "type_declaration",
    "module",
}

FUNCTION_NODE_TYPES = {
    "function_definition",
    "function_declaration",
    "function_item",
    "method_definition",
    "method_declaration",
    "arrow_function",
    "generator_function_declaration",
    "singleton_method",
    "method",
}

IMPORT_NODE_TYPES = {
    "import_statement",
    "import_from_statement",
    "import_declaration",
    "preproc_include",
    "use_declaration",
    "using_directive",
    "namespace_use_declaration",
}

# Wrapper nodes in Python/JS/TS/Java that hold the actual definition inside
DECORATED_WRAPPER_TYPES = {
    "decorated_definition",
    "export_statement",
}

MAX_CHUNK_LINES = 140
MAX_CHUNK_CHARS = 5500
FALLBACK_WINDOW_LINES = 80
FALLBACK_OVERLAP_LINES = 15


@dataclass
class ParsedFileResult:
    file_path: str
    language: str
    line_count: int
    symbols: List[SymbolInfo]
    imports: List[str]
    chunks: List[CodeChunkOut]
    had_parse_errors: bool = False


def _make_chunk_id(file_path: str, line_start: int, line_end: int, symbol_name: str) -> str:
    raw = f"{file_path}:{line_start}:{line_end}:{symbol_name}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def _get_ts_parser(language: str):
    if language not in AST_SUPPORTED_LANGUAGES:
        return None
    try:
        from tree_sitter import Language, Parser

        lang_ptr = None
        if language == "python":
            import tree_sitter_python as tsp
            lang_ptr = tsp.language()
        elif language == "javascript":
            import tree_sitter_javascript as tsjs
            lang_ptr = tsjs.language()
        elif language == "typescript":
            import tree_sitter_typescript as tsts
            lang_ptr = tsts.language_typescript()
        elif language == "tsx":
            import tree_sitter_typescript as tsts
            lang_ptr = tsts.language_tsx()
        elif language == "java":
            import tree_sitter_java as tsjava
            lang_ptr = tsjava.language()
        elif language == "c":
            import tree_sitter_c as tsc
            lang_ptr = tsc.language()
        elif language == "cpp":
            import tree_sitter_cpp as tscpp
            lang_ptr = tscpp.language()
        elif language == "go":
            import tree_sitter_go as tsgo
            lang_ptr = tsgo.language()
        elif language == "rust":
            import tree_sitter_rust as tsrust
            lang_ptr = tsrust.language()
        elif language == "bash":
            import tree_sitter_bash as tsbash
            lang_ptr = tsbash.language()

        if lang_ptr is None:
            return None
        return Parser(Language(lang_ptr))
    except Exception as exc:
        logger.debug("Tree-sitter parser unavailable for %s: %s", language, exc)
        return None


def _node_text(node, source_bytes: bytes) -> str:
    return source_bytes[node.start_byte : node.end_byte].decode("utf-8", errors="replace")


def _extract_identifier(node, source_bytes: bytes) -> str:
    """Extract the most descriptive symbol identifier from a Tree-sitter AST node."""
    # Check named fields first (Tree-sitter standard grammars use 'name' or 'declarator')
    name_node = node.child_by_field_name("name")
    if name_node is not None:
        return _node_text(name_node, source_bytes).strip()

    declarator = node.child_by_field_name("declarator")
    if declarator is not None:
        # C/C++ function_declarator -> identifier / field_identifier
        inner = declarator.child_by_field_name("declarator") or declarator.child_by_field_name("name")
        if inner is not None:
            return _node_text(inner, source_bytes).strip()
        for child in declarator.children:
            if "identifier" in child.type:
                return _node_text(child, source_bytes).strip()
        return _node_text(declarator, source_bytes).split("(")[0].strip()

    # Go type_declaration -> type_spec -> type_identifier
    for child in node.children:
        if child.type in {"type_spec", "variable_declarator"}:
            sub = _extract_identifier(child, source_bytes)
            if sub and sub != "<anonymous>":
                return sub
        if child.type in {
            "identifier",
            "type_identifier",
            "property_identifier",
            "field_identifier",
            "constant",
        }:
            return _node_text(child, source_bytes).strip()

    # Rust impl_item: look for type child
    type_node = node.child_by_field_name("type")
    if type_node is not None:
        return _node_text(type_node, source_bytes).strip()

    return "<anonymous>"


def _classify_kind(node_type: str, has_parent_class: bool) -> str:
    if "interface" in node_type:
        return "interface"
    if "struct" in node_type:
        return "struct"
    if "impl" in node_type:
        return "impl"
    if "enum" in node_type:
        return "enum"
    if node_type in CLASS_NODE_TYPES:
        return "class"
    if has_parent_class or "method" in node_type:
        return "method"
    return "function"


def _first_signature_line(text: str) -> str:
    for line in text.splitlines():
        stripped = line.strip()
        if stripped and not stripped.startswith(("@", "#", "//", "/*")):
            return stripped[:180]
    first = text.splitlines()[0].strip() if text.splitlines() else ""
    return first[:180]


class TreeSitterCodeParser:
    """AST-aware code parser and chunker powered by Tree-sitter."""

    def parse_file(self, file_path: str, content: str, language: str) -> ParsedFileResult:
        lines = content.splitlines()
        line_count = len(lines)
        if not content.strip():
            return ParsedFileResult(
                file_path=file_path,
                language=language,
                line_count=line_count,
                symbols=[],
                imports=[],
                chunks=[],
            )

        parser = _get_ts_parser(language)
        if parser is None:
            chunks = self._fallback_chunk_lines(file_path, language, lines, imports=[])
            return ParsedFileResult(
                file_path=file_path,
                language=language,
                line_count=line_count,
                symbols=[],
                imports=[],
                chunks=chunks,
            )

        source_bytes = content.encode("utf-8", errors="replace")
        try:
            tree = parser.parse(source_bytes)
        except Exception as exc:
            logger.warning("Tree-sitter parse error on %s: %s", file_path, exc)
            chunks = self._fallback_chunk_lines(file_path, language, lines, imports=[])
            return ParsedFileResult(
                file_path=file_path,
                language=language,
                line_count=line_count,
                symbols=[],
                imports=[],
                chunks=chunks,
                had_parse_errors=True,
            )

        root = tree.root_node
        had_errors = bool(root.has_error)
        imports: List[str] = []
        symbols: List[SymbolInfo] = []
        top_level_nodes: List[Tuple[object, str, str, int, int]] = []
        # (node, symbol_name, symbol_kind, line_start, line_end)

        self._collect_ast_items(
            node=root,
            source_bytes=source_bytes,
            parent_class=None,
            imports=imports,
            symbols=symbols,
            top_level_nodes=top_level_nodes,
            depth=0,
        )

        # Deduplicate imports preserving order
        seen_imports: set[str] = set()
        unique_imports: List[str] = []
        for imp in imports:
            clean_imp = " ".join(imp.split())
            if clean_imp and clean_imp not in seen_imports:
                seen_imports.add(clean_imp)
                unique_imports.append(clean_imp)
        unique_imports = unique_imports[:30]

        chunks = self._build_ast_chunks(
            file_path=file_path,
            language=language,
            lines=lines,
            source_bytes=source_bytes,
            symbols=symbols,
            top_level_nodes=top_level_nodes,
            imports=unique_imports,
        )

        if not chunks:
            chunks = self._fallback_chunk_lines(file_path, language, lines, imports=unique_imports)

        return ParsedFileResult(
            file_path=file_path,
            language=language,
            line_count=line_count,
            symbols=symbols,
            imports=unique_imports,
            chunks=chunks,
            had_parse_errors=had_errors,
        )

    def _collect_ast_items(
        self,
        node,
        source_bytes: bytes,
        parent_class: Optional[str],
        imports: List[str],
        symbols: List[SymbolInfo],
        top_level_nodes: List[Tuple[object, str, str, int, int]],
        depth: int,
    ) -> None:
        if depth > 12:
            return

        ntype = node.type

        # Root AST node (e.g. Python `module`, JS `program`, Go `source_file`) must always recurse
        if depth == 0:
            for child in node.children:
                self._collect_ast_items(
                    child, source_bytes, parent_class, imports, symbols, top_level_nodes, depth + 1
                )
            return

        if ntype in IMPORT_NODE_TYPES:
            imp_text = _node_text(node, source_bytes).strip()
            if imp_text:
                imports.append(imp_text[:240])
            return

        # Handle decorated / exported wrappers as the outer boundary for the chunk
        if ntype in DECORATED_WRAPPER_TYPES:
            inner_target = None
            for child in node.children:
                if child.type in CLASS_NODE_TYPES or child.type in FUNCTION_NODE_TYPES:
                    inner_target = child
                    break
            if inner_target is not None:
                sym_name = _extract_identifier(inner_target, source_bytes)
                sym_kind = _classify_kind(inner_target.type, parent_class is not None)
                line_start = node.start_point[0] + 1
                line_end = node.end_point[0] + 1
                sig = _first_signature_line(_node_text(inner_target, source_bytes))
                symbols.append(
                    SymbolInfo(
                        name=sym_name,
                        kind=sym_kind,
                        line_start=line_start,
                        line_end=line_end,
                        signature=sig,
                        parent=parent_class,
                    )
                )
                if parent_class is None:
                    top_level_nodes.append((node, sym_name, sym_kind, line_start, line_end))

                if sym_kind in {"class", "interface", "struct", "impl"}:
                    for child in inner_target.children:
                        self._collect_ast_items(
                            child, source_bytes, sym_name, imports, symbols, top_level_nodes, depth + 1
                        )
                return

        if ntype in CLASS_NODE_TYPES:
            sym_name = _extract_identifier(node, source_bytes)
            sym_kind = _classify_kind(ntype, False)
            line_start = node.start_point[0] + 1
            line_end = node.end_point[0] + 1
            sig = _first_signature_line(_node_text(node, source_bytes))
            symbols.append(
                SymbolInfo(
                    name=sym_name,
                    kind=sym_kind,
                    line_start=line_start,
                    line_end=line_end,
                    signature=sig,
                    parent=parent_class,
                )
            )
            if parent_class is None:
                top_level_nodes.append((node, sym_name, sym_kind, line_start, line_end))

            for child in node.children:
                self._collect_ast_items(
                    child, source_bytes, sym_name, imports, symbols, top_level_nodes, depth + 1
                )
            return

        if ntype in FUNCTION_NODE_TYPES:
            sym_name = _extract_identifier(node, source_bytes)
            # Skip anonymous inline callbacks nested deep inside statements unless top-level
            if sym_name == "<anonymous>" and parent_class is None and depth > 2:
                return
            sym_kind = _classify_kind(ntype, parent_class is not None)
            line_start = node.start_point[0] + 1
            line_end = node.end_point[0] + 1
            sig = _first_signature_line(_node_text(node, source_bytes))
            symbols.append(
                SymbolInfo(
                    name=sym_name,
                    kind=sym_kind,
                    line_start=line_start,
                    line_end=line_end,
                    signature=sig,
                    parent=parent_class,
                )
            )
            if parent_class is None:
                top_level_nodes.append((node, sym_name, sym_kind, line_start, line_end))
            return

        # Handle JS/TS `const foo = (...) => { ... }` or `const foo = function() { ... }`
        if ntype in {"lexical_declaration", "variable_declaration"} and depth <= 2:
            for child in node.children:
                if child.type == "variable_declarator":
                    val_node = child.child_by_field_name("value")
                    if val_node is not None and val_node.type in {"arrow_function", "function_expression", "function"}:
                        sym_name = _extract_identifier(child, source_bytes)
                        line_start = node.start_point[0] + 1
                        line_end = node.end_point[0] + 1
                        sig = _first_signature_line(_node_text(node, source_bytes))
                        symbols.append(
                            SymbolInfo(
                                name=sym_name,
                                kind="function",
                                line_start=line_start,
                                line_end=line_end,
                                signature=sig,
                                parent=parent_class,
                            )
                        )
                        if parent_class is None:
                            top_level_nodes.append((node, sym_name, "function", line_start, line_end))
                        return

        for child in node.children:
            self._collect_ast_items(
                child, source_bytes, parent_class, imports, symbols, top_level_nodes, depth + 1
            )

    def _build_ast_chunks(
        self,
        file_path: str,
        language: str,
        lines: List[str],
        source_bytes: bytes,
        symbols: List[SymbolInfo],
        top_level_nodes: List[Tuple[object, str, str, int, int]],
        imports: List[str],
    ) -> List[CodeChunkOut]:
        chunks: List[CodeChunkOut] = []
        covered_lines: set[int] = set()

        # Sort top-level AST nodes by line_start
        sorted_nodes = sorted(top_level_nodes, key=lambda item: (item[3], item[4]))

        for _, sym_name, sym_kind, line_start, line_end in sorted_nodes:
            for ln in range(line_start, line_end + 1):
                covered_lines.add(ln)

            block_lines = lines[line_start - 1 : line_end]
            block_text = "\n".join(block_lines)

            # If a class/struct is compact, keep it intact; if large, emit header + per-method chunks
            if sym_kind in {"class", "interface", "struct", "impl"} and (
                len(block_lines) > MAX_CHUNK_LINES or len(block_text) > MAX_CHUNK_CHARS
            ):
                child_methods = [
                    s for s in symbols if s.parent == sym_name and s.line_start >= line_start and s.line_end <= line_end
                ]
                if child_methods:
                    first_method_line = min(m.line_start for m in child_methods)
                    header_end = max(line_start, first_method_line - 1)
                    header_text = "\n".join(lines[line_start - 1 : header_end]).strip()
                    if header_text:
                        chunks.append(
                            CodeChunkOut(
                                chunk_id=_make_chunk_id(file_path, line_start, header_end, f"{sym_name} (header)"),
                                file_path=file_path,
                                language=language,
                                symbol_name=sym_name,
                                symbol_kind=sym_kind,
                                line_start=line_start,
                                line_end=header_end,
                                content=header_text,
                                imports=imports,
                            )
                        )
                    for method in child_methods:
                        m_lines = lines[method.line_start - 1 : method.line_end]
                        self._append_sized_chunks(
                            chunks=chunks,
                            file_path=file_path,
                            language=language,
                            symbol_name=f"{sym_name}.{method.name}",
                            symbol_kind="method",
                            start_line=method.line_start,
                            block_lines=m_lines,
                            imports=imports,
                        )
                    continue

            self._append_sized_chunks(
                chunks=chunks,
                file_path=file_path,
                language=language,
                symbol_name=sym_name,
                symbol_kind=sym_kind,
                start_line=line_start,
                block_lines=block_lines,
                imports=imports,
            )

        # Capture module-level code outside functions/classes (routes, exports, main blocks, config)
        uncovered_ranges = self._contiguous_uncovered_ranges(len(lines), covered_lines, lines)
        for rng_start, rng_end in uncovered_ranges:
            seg_lines = lines[rng_start - 1 : rng_end]
            if not "\n".join(seg_lines).strip():
                continue
            self._append_sized_chunks(
                chunks=chunks,
                file_path=file_path,
                language=language,
                symbol_name="<module>",
                symbol_kind="module",
                start_line=rng_start,
                block_lines=seg_lines,
                imports=imports,
            )

        chunks.sort(key=lambda c: (c.line_start, c.line_end))
        return chunks

    def _contiguous_uncovered_ranges(
        self, total_lines: int, covered: set[int], lines: List[str]
    ) -> List[Tuple[int, int]]:
        ranges: List[Tuple[int, int]] = []
        cur_start: Optional[int] = None
        for ln in range(1, total_lines + 1):
            if ln not in covered and lines[ln - 1].strip():
                if cur_start is None:
                    cur_start = ln
            else:
                if cur_start is not None and ln not in covered:
                    # keep small blank lines inside same module block
                    continue
                if cur_start is not None:
                    ranges.append((cur_start, ln - 1))
                    cur_start = None
        if cur_start is not None:
            ranges.append((cur_start, total_lines))
        return ranges

    def _append_sized_chunks(
        self,
        chunks: List[CodeChunkOut],
        file_path: str,
        language: str,
        symbol_name: str,
        symbol_kind: str,
        start_line: int,
        block_lines: List[str],
        imports: List[str],
    ) -> None:
        text = "\n".join(block_lines).strip("\n")
        if not text.strip():
            return
        if len(block_lines) <= MAX_CHUNK_LINES and len(text) <= MAX_CHUNK_CHARS:
            end_line = start_line + len(block_lines) - 1
            chunks.append(
                CodeChunkOut(
                    chunk_id=_make_chunk_id(file_path, start_line, end_line, symbol_name),
                    file_path=file_path,
                    language=language,
                    symbol_name=symbol_name,
                    symbol_kind=symbol_kind,
                    line_start=start_line,
                    line_end=end_line,
                    content=text,
                    imports=imports,
                )
            )
            return

        # Split oversized AST blocks cleanly by line windows with small overlap
        step = max(40, MAX_CHUNK_LINES - 15)
        idx = 0
        part = 1
        while idx < len(block_lines):
            sub_lines = block_lines[idx : idx + MAX_CHUNK_LINES]
            sub_text = "\n".join(sub_lines)
            # Enforce char cap cleanly on line boundaries
            while len(sub_text) > MAX_CHUNK_CHARS and len(sub_lines) > 10:
                sub_lines = sub_lines[:-5]
                sub_text = "\n".join(sub_lines)
            seg_start = start_line + idx
            seg_end = seg_start + len(sub_lines) - 1
            label = symbol_name if part == 1 else f"{symbol_name} (part {part})"
            if sub_text.strip():
                chunks.append(
                    CodeChunkOut(
                        chunk_id=_make_chunk_id(file_path, seg_start, seg_end, label),
                        file_path=file_path,
                        language=language,
                        symbol_name=label,
                        symbol_kind=symbol_kind,
                        line_start=seg_start,
                        line_end=seg_end,
                        content=sub_text,
                        imports=imports,
                    )
                )
            if idx + len(sub_lines) >= len(block_lines):
                break
            idx += min(step, max(20, len(sub_lines) - 10))
            part += 1

    def _fallback_chunk_lines(
        self, file_path: str, language: str, lines: List[str], imports: List[str]
    ) -> List[CodeChunkOut]:
        chunks: List[CodeChunkOut] = []
        if not lines:
            return chunks
        idx = 0
        part = 1
        step = FALLBACK_WINDOW_LINES - FALLBACK_OVERLAP_LINES
        while idx < len(lines):
            sub_lines = lines[idx : idx + FALLBACK_WINDOW_LINES]
            text = "\n".join(sub_lines).strip("\n")
            if text.strip():
                seg_start = idx + 1
                seg_end = idx + len(sub_lines)
                sym = f"<section {part}>" if language in {"markdown", "text"} else f"<module {part}>"
                chunks.append(
                    CodeChunkOut(
                        chunk_id=_make_chunk_id(file_path, seg_start, seg_end, sym),
                        file_path=file_path,
                        language=language,
                        symbol_name=sym,
                        symbol_kind="section" if language in {"markdown", "text"} else "module",
                        line_start=seg_start,
                        line_end=seg_end,
                        content=text,
                        imports=imports,
                    )
                )
            if idx + FALLBACK_WINDOW_LINES >= len(lines):
                break
            idx += step
            part += 1
        return chunks
