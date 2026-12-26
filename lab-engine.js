/* ==========================================================================
   Chess-O-Pedia Lab — compact chess engine + search
   - Complete legal move generation (castling, en passant, promotion)
   - make/unmake with undo stack so the search runs at a useful speed
   - Negamax alpha-beta + quiescence + iterative deepening (no libraries)
   Works in the page and inside a Web Worker (attaches to `self`).
   ========================================================================== */
(function (global) {
  'use strict';

  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  var FILES = 'abcdefgh';
  var MATE = 100000;
  var INF = 1000000;
  var PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

  var KNIGHT_DELTAS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  var KING_DELTAS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  var BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  var ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  /* Piece-square tables, in centipawns. Row 0 is rank 8, row 7 is rank 1,
     always written from White's point of view. Black mirrors vertically. */
  var PST = {
    p: [
       0,   0,   0,   0,   0,   0,   0,   0,
      60,  60,  60,  60,  60,  60,  60,  60,
      35,  35,  45,  55,  55,  45,  35,  35,
      15,  15,  25,  35,  35,  25,  15,  15,
       5,   5,  10,  24,  24,  10,   5,   5,
       5,   0,   5,  15,  15,   5,   0,   5,
       5,  10,  10,  -8,  -8,  10,  10,   5,
       0,   0,   0,   0,   0,   0,   0,   0
    ],
    n: [
     -50, -40, -30, -30, -30, -30, -40, -50,
     -40, -20,   0,   5,   5,   0, -20, -40,
     -30,   5,  15,  20,  20,  15,   5, -30,
     -30,   0,  20,  25,  25,  20,   0, -30,
     -30,   5,  20,  25,  25,  20,   5, -30,
     -30,   0,  15,  20,  20,  15,   0, -30,
     -40, -20,   0,   5,   5,   0, -20, -40,
     -50, -40, -30, -30, -30, -30, -40, -50
    ],
    b: [
     -20, -10, -10, -10, -10, -10, -10, -20,
     -10,   0,   0,   0,   0,   0,   0, -10,
     -10,   0,  10,  10,  10,  10,   0, -10,
     -10,   5,   5,  10,  10,   5,   5, -10,
     -10,   0,  10,  10,  10,  10,   0, -10,
     -10,  10,  10,  10,  10,  10,  10, -10,
     -10,   5,   0,   0,   0,   0,   5, -10,
     -20, -10, -10, -10, -10, -10, -10, -20
    ],
    r: [
       0,   0,   0,   0,   0,   0,   0,   0,
      10,  15,  15,  15,  15,  15,  15,  10,
      -5,   0,   0,   0,   0,   0,   0,  -5,
      -5,   0,   0,   0,   0,   0,   0,  -5,
      -5,   0,   0,   0,   0,   0,   0,  -5,
      -5,   0,   0,   0,   0,   0,   0,  -5,
       5,  10,  10,  10,  10,  10,  10,   5,
       0,   0,   5,  10,  10,   5,   0,   0
    ],
    q: [
     -20, -10, -10,  -5,  -5, -10, -10, -20,
     -10,   0,   0,   0,   0,   0,   0, -10,
     -10,   0,   5,   5,   5,   5,   0, -10,
      -5,   0,   5,   5,   5,   5,   0,  -5,
       0,   0,   5,   5,   5,   5,   0,  -5,
     -10,   5,   5,   5,   5,   5,   0, -10,
     -10,   0,   5,   0,   0,   0,   0, -10,
     -20, -10, -10,  -5,  -5, -10, -10, -20
    ],
    k: [
     -30, -40, -40, -50, -50, -40, -40, -30,
     -30, -40, -40, -50, -50, -40, -40, -30,
     -30, -40, -40, -50, -50, -40, -40, -30,
     -30, -40, -40, -50, -50, -40, -40, -30,
     -20, -30, -30, -40, -40, -30, -30, -20,
     -10, -20, -20, -20, -20, -20, -20, -10,
      20,  20,   0,   0,   0,   0,  20,  20,
      20,  30,  10,   0,   0,  10,  30,  20
    ],
    ke: [
     -50, -40, -30, -20, -20, -30, -40, -50,
     -30, -20, -10,   0,   0, -10, -20, -30,
     -30, -10,  20,  30,  30,  20, -10, -30,
     -30, -10,  30,  40,  40,  30, -10, -30,
     -30, -10,  30,  40,  40,  30, -10, -30,
     -30, -10,  20,  30,  30,  20, -10, -30,
     -30, -30,   0,   0,   0,   0, -30, -30,
     -50, -30, -30, -30, -30, -30, -30, -50
    ]
  };

  function sqName(i) { return FILES[i & 7] + (8 - (i >> 3)); }
  function sqIndex(name) {
    if (!name || name.length < 2) return -1;
    var c = FILES.indexOf(name.charAt(0));
    var r = 8 - Number(name.charAt(1));
    if (c < 0 || r < 0 || r > 7) return -1;
    return r * 8 + c;
  }
  function colorOf(p) { return p ? (p === p.toUpperCase() ? 'w' : 'b') : null; }
  function mirror(i) { return (7 - (i >> 3)) * 8 + (i & 7); }
  function other(color) { return color === 'w' ? 'b' : 'w'; }
  function sameMove(a, b) {
    return !!a && !!b && a.from === b.from && a.to === b.to && (a.promotion || '') === (b.promotion || '');
  }

  function normalizeSan(san) {
    return String(san || '')
      .replace(/^\s*\d+\.(\.\.)?\s*/, '')
      .replace(/[!?]+$/g, '')
      .replace(/0-0-0/g, 'O-O-O')
      .replace(/0-0/g, 'O-O')
      .replace(/[+#]+$/g, '')
      .trim();
  }

  /* ----------------------------------------------------------------------
     Position
     ---------------------------------------------------------------------- */
  function Chess(fen) {
    this.board = new Array(64);
    this.turn = 'w';
    this.castling = '';
    this.ep = -1;
    this.halfmove = 0;
    this.fullmove = 1;
    this.undoStack = [];
    this.load(fen || START_FEN);
  }

  Chess.prototype.load = function (fen) {
    var parts = String(fen || '').trim().split(/\s+/);
    var rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('FEN needs 8 ranks');
    var board = new Array(64);
    for (var i = 0; i < 64; i++) board[i] = '';
    for (var r = 0; r < 8; r++) {
      var row = rows[r], c = 0;
      for (var k = 0; k < row.length; k++) {
        var ch = row.charAt(k);
        if (ch >= '1' && ch <= '8') c += Number(ch);
        else {
          if ('pnbrqkPNBRQK'.indexOf(ch) === -1) throw new Error('Invalid piece in FEN: ' + ch);
          if (c > 7) throw new Error('Too many squares in FEN rank ' + (8 - r));
          board[r * 8 + c] = ch; c++;
        }
      }
      if (c !== 8) throw new Error('FEN rank ' + (8 - r) + ' does not have 8 squares');
    }
    this.board = board;
    this.turn = parts[1] === 'b' ? 'b' : 'w';
    this.castling = parts[2] && parts[2] !== '-' ? parts[2].replace(/[^KQkq]/g, '') : '';
    this.ep = parts[3] && parts[3] !== '-' ? sqIndex(parts[3]) : -1;
    this.halfmove = Math.max(0, Number(parts[4]) || 0);
    this.fullmove = Math.max(1, Number(parts[5]) || 1);
    this.undoStack = [];
  };

  Chess.prototype.fen = function () {
    var rows = [];
    for (var r = 0; r < 8; r++) {
      var s = '', empty = 0;
      for (var c = 0; c < 8; c++) {
        var p = this.board[r * 8 + c];
        if (!p) empty++;
        else { if (empty) { s += empty; empty = 0; } s += p; }
      }
      if (empty) s += empty;
      rows.push(s);
    }
    return [rows.join('/'), this.turn, this.castling || '-', this.ep >= 0 ? sqName(this.ep) : '-', this.halfmove, this.fullmove].join(' ');
  };

  Chess.prototype.place = function (sq, piece) { this.board[sq] = piece || ''; };
  Chess.prototype.pieceAt = function (sq) { return this.board[sq]; };
  Chess.prototype.clone = function () { return new Chess(this.fen()); };
  Chess.prototype.turnColor = function () { return this.turn; };

  Chess.prototype.kingSquare = function (color) {
    var target = color === 'w' ? 'K' : 'k';
    for (var i = 0; i < 64; i++) if (this.board[i] === target) return i;
    return -1;
  };

  Chess.prototype.isAttacked = function (sq, by) {
    var board = this.board, r = sq >> 3, c = sq & 7, i, rr, cc, p;
    // Pawns
    if (by === 'w') {
      if (r < 7) {
        if (c > 0 && board[sq + 7] === 'P') return true;
        if (c < 7 && board[sq + 9] === 'P') return true;
      }
    } else {
      if (r > 0) {
        if (c > 0 && board[sq - 9] === 'p') return true;
        if (c < 7 && board[sq - 7] === 'p') return true;
      }
    }
    // Knights
    var knight = by === 'w' ? 'N' : 'n';
    for (i = 0; i < 8; i++) {
      rr = r + KNIGHT_DELTAS[i][0]; cc = c + KNIGHT_DELTAS[i][1];
      if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && board[rr * 8 + cc] === knight) return true;
    }
    // King
    var king = by === 'w' ? 'K' : 'k';
    for (i = 0; i < 8; i++) {
      rr = r + KING_DELTAS[i][0]; cc = c + KING_DELTAS[i][1];
      if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && board[rr * 8 + cc] === king) return true;
    }
    // Sliders
    for (var d = 0; d < 4; d++) {
      rr = r + BISHOP_DIRS[d][0]; cc = c + BISHOP_DIRS[d][1];
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        p = board[rr * 8 + cc];
        if (p) {
          if (colorOf(p) === by && (p === 'B' || p === 'b' || p === 'Q' || p === 'q')) return true;
          break;
        }
        rr += BISHOP_DIRS[d][0]; cc += BISHOP_DIRS[d][1];
      }
    }
    for (var d2 = 0; d2 < 4; d2++) {
      rr = r + ROOK_DIRS[d2][0]; cc = c + ROOK_DIRS[d2][1];
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        p = board[rr * 8 + cc];
        if (p) {
          if (colorOf(p) === by && (p === 'R' || p === 'r' || p === 'Q' || p === 'q')) return true;
          break;
        }
        rr += ROOK_DIRS[d2][0]; cc += ROOK_DIRS[d2][1];
      }
    }
    return false;
  };

  Chess.prototype.inCheck = function (color) {
    color = color || this.turn;
    var ks = this.kingSquare(color);
    return ks >= 0 && this.isAttacked(ks, other(color));
  };

  Chess.prototype._mk = function (from, to, piece, captured, capturedSq, promotion, castle, ep, double) {
    return {
      from: from, to: to, piece: piece,
      captured: captured || '', capturedSq: capturedSq == null ? -1 : capturedSq,
      promotion: promotion || '', castle: castle || '',
      ep: !!ep, double: !!double
    };
  };

  /* Pseudo-legal move generation. `capturesOnly` keeps captures and promotions
     for quiescence search. Legality (king safety) is checked by legalMoves(). */
  Chess.prototype.pseudoMoves = function (capturesOnly) {
    var board = this.board, us = this.turn, them = other(us), moves = [];
    var white = us === 'w';
    var dir = white ? -8 : 8;
    var startRow = white ? 6 : 1;
    var promoRow = white ? 0 : 7;
    var r, c, i, p, rr, cc, t, target, d, k;

    for (r = 0; r < 8; r++) {
      for (c = 0; c < 8; c++) {
        i = r * 8 + c; p = board[i];
        if (!p || colorOf(p) !== us) continue;
        var type = p.toLowerCase();

        if (type === 'p') {
          var one = i + dir;
          if ((one >> 3) === promoRow) {
            if (!board[one]) {
              var promos = capturesOnly ? ['q'] : ['q', 'r', 'b', 'n'];
              for (k = 0; k < promos.length; k++) moves.push(this._mk(i, one, p, '', -1, promos[k], '', false, false));
            }
          } else if (!capturesOnly && !board[one]) {
            moves.push(this._mk(i, one, p, '', -1, '', '', false, false));
            if (r === startRow && !board[one + dir]) moves.push(this._mk(i, one + dir, p, '', -1, '', '', false, true));
          }
          for (d = -1; d <= 1; d += 2) {
            cc = c + d;
            if (cc < 0 || cc > 7) continue;
            t = one + d; target = board[t];
            if (target && colorOf(target) === them) {
              if ((t >> 3) === promoRow) {
                var capPromos = capturesOnly ? ['q'] : ['q', 'r', 'b', 'n'];
                for (k = 0; k < capPromos.length; k++) moves.push(this._mk(i, t, p, target, t, capPromos[k], '', false, false));
              } else {
                moves.push(this._mk(i, t, p, target, t, '', '', false, false));
              }
            } else if (!target && t === this.ep) {
              var capSq = t - dir;
              moves.push(this._mk(i, t, p, board[capSq], capSq, '', '', true, false));
            }
          }
        } else if (type === 'n' || type === 'k') {
          var deltas = type === 'n' ? KNIGHT_DELTAS : KING_DELTAS;
          for (k = 0; k < 8; k++) {
            rr = r + deltas[k][0]; cc = c + deltas[k][1];
            if (rr < 0 || rr > 7 || cc < 0 || cc > 7) continue;
            t = rr * 8 + cc; target = board[t];
            if (target) {
              if (colorOf(target) === them) moves.push(this._mk(i, t, p, target, t, '', '', false, false));
            } else if (!capturesOnly) {
              moves.push(this._mk(i, t, p, '', -1, '', '', false, false));
            }
          }
          if (type === 'k' && !capturesOnly && !this.inCheck(us)) {
            if (white && i === 60) {
              if (this.castling.indexOf('K') !== -1 && !board[61] && !board[62] && board[63] === 'R' &&
                  !this.isAttacked(61, 'b') && !this.isAttacked(62, 'b')) moves.push(this._mk(60, 62, p, '', -1, '', 'K', false, false));
              if (this.castling.indexOf('Q') !== -1 && !board[59] && !board[58] && !board[57] && board[56] === 'R' &&
                  !this.isAttacked(59, 'b') && !this.isAttacked(58, 'b')) moves.push(this._mk(60, 58, p, '', -1, '', 'Q', false, false));
            } else if (!white && i === 4) {
              if (this.castling.indexOf('k') !== -1 && !board[5] && !board[6] && board[7] === 'r' &&
                  !this.isAttacked(5, 'w') && !this.isAttacked(6, 'w')) moves.push(this._mk(4, 6, p, '', -1, '', 'k', false, false));
              if (this.castling.indexOf('q') !== -1 && !board[3] && !board[2] && !board[1] && board[0] === 'r' &&
                  !this.isAttacked(3, 'w') && !this.isAttacked(2, 'w')) moves.push(this._mk(4, 2, p, '', -1, '', 'q', false, false));
            }
          }
        } else {
          var dirs = type === 'b' ? BISHOP_DIRS : type === 'r' ? ROOK_DIRS : BISHOP_DIRS.concat(ROOK_DIRS);
          for (d = 0; d < dirs.length; d++) {
            rr = r + dirs[d][0]; cc = c + dirs[d][1];
            while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
              t = rr * 8 + cc; target = board[t];
              if (target) {
                if (colorOf(target) === them) moves.push(this._mk(i, t, p, target, t, '', '', false, false));
                break;
              }
              if (!capturesOnly) moves.push(this._mk(i, t, p, '', -1, '', '', false, false));
              rr += dirs[d][0]; cc += dirs[d][1];
            }
          }
        }
      }
    }
    return moves;
  };

  Chess.prototype.makeMove = function (move) {
    var board = this.board, us = this.turn, them = other(us);
    var piece = board[move.from];
    if (!piece) return null;
    var undo = {
      move: move, piece: piece,
      captured: move.captured || '', capturedSq: move.capturedSq,
      castling: this.castling, ep: this.ep,
      halfmove: this.halfmove, fullmove: this.fullmove, turn: us
    };
    board[move.from] = '';
    if (move.ep) board[move.capturedSq] = '';
    board[move.to] = move.promotion ? (us === 'w' ? move.promotion.toUpperCase() : move.promotion) : piece;
    if (move.castle) {
      if (move.castle === 'K') { board[61] = board[63]; board[63] = ''; }
      else if (move.castle === 'Q') { board[59] = board[56]; board[56] = ''; }
      else if (move.castle === 'k') { board[5] = board[7]; board[7] = ''; }
      else if (move.castle === 'q') { board[3] = board[0]; board[0] = ''; }
    }
    var cast = this.castling;
    var strip = function (ch) { if (cast.indexOf(ch) !== -1) cast = cast.replace(ch, ''); };
    var type = piece.toLowerCase();
    if (type === 'k') { strip(us === 'w' ? 'K' : 'k'); strip(us === 'w' ? 'Q' : 'q'); }
    if (move.from === 63 || move.to === 63) strip('K');
    if (move.from === 56 || move.to === 56) strip('Q');
    if (move.from === 7 || move.to === 7) strip('k');
    if (move.from === 0 || move.to === 0) strip('q');
    this.castling = cast;
    this.ep = move.double ? ((move.from + move.to) >> 1) : -1;
    this.halfmove = (type === 'p' || move.captured) ? 0 : this.halfmove + 1;
    if (us === 'b') this.fullmove++;
    this.turn = them;
    this.undoStack.push(undo);
    return move;
  };

  Chess.prototype.undoMove = function () {
    var u = this.undoStack.pop();
    if (!u) return null;
    var m = u.move, b = this.board;
    b[m.to] = '';
    if (m.castle === 'K') { b[63] = 'R'; b[61] = ''; }
    else if (m.castle === 'Q') { b[56] = 'R'; b[59] = ''; }
    else if (m.castle === 'k') { b[7] = 'r'; b[5] = ''; }
    else if (m.castle === 'q') { b[0] = 'r'; b[3] = ''; }
    b[m.from] = u.piece;
    if (u.captured) b[u.capturedSq] = u.captured;
    this.castling = u.castling;
    this.ep = u.ep;
    this.halfmove = u.halfmove;
    this.fullmove = u.fullmove;
    this.turn = u.turn;
    return m;
  };

  Chess.prototype.legalMoves = function () {
    var pseudo = this.pseudoMoves(false), us = this.turn, out = [];
    for (var i = 0; i < pseudo.length; i++) {
      this.makeMove(pseudo[i]);
      if (!this.inCheck(us)) out.push(pseudo[i]);
      this.undoMove();
    }
    return out;
  };

  Chess.prototype.hasLegalMove = function () {
    var moves = this.legalMoves();
    return moves.length > 0;
  };

  Chess.prototype.isCheckmate = function () { return this.inCheck(this.turn) && !this.hasLegalMove(); };
  Chess.prototype.isStalemate = function () { return !this.inCheck(this.turn) && !this.hasLegalMove(); };

  Chess.prototype.san = function (move, legal) {
    legal = legal || this.legalMoves();
    var san, type = move.piece.toLowerCase();
    if (move.castle === 'K' || move.castle === 'k') san = 'O-O';
    else if (move.castle === 'Q' || move.castle === 'q') san = 'O-O-O';
    else if (type === 'p') {
      san = (move.captured ? FILES[move.from & 7] + 'x' : '') + sqName(move.to);
      if (move.promotion) san += '=' + move.promotion.toUpperCase();
    } else {
      var dis = '', sameFile = false, sameRank = false, any = false;
      for (var i = 0; i < legal.length; i++) {
        var m = legal[i];
        if (m.from === move.from || m.to !== move.to || m.piece !== move.piece || (m.promotion || '') !== (move.promotion || '')) continue;
        any = true;
        if ((m.from & 7) === (move.from & 7)) sameFile = true;
        if ((m.from >> 3) === (move.from >> 3)) sameRank = true;
      }
      if (any) dis = !sameFile ? FILES[move.from & 7] : (!sameRank ? String(8 - (move.from >> 3)) : sqName(move.from));
      san = type.toUpperCase() + dis + (move.captured ? 'x' : '') + sqName(move.to);
    }
    this.makeMove(move);
    var opp = this.turn, chk = this.inCheck(opp), replies = 0;
    if (chk) replies = this.legalMoves().length;
    this.undoMove();
    if (chk) san += replies ? '+' : '#';
    return san;
  };

  Chess.prototype.sanMap = function (legal) {
    legal = legal || this.legalMoves();
    var map = {};
    for (var i = 0; i < legal.length; i++) {
      var m = legal[i];
      map[normalizeSan(this.san(m, legal))] = m;
    }
    return map;
  };

  Chess.prototype.moveFromUci = function (uci, legal) {
    if (!uci || uci.length < 4) return null;
    var from = sqIndex(uci.slice(0, 2)), to = sqIndex(uci.slice(2, 4));
    var promo = uci.length > 4 ? uci.charAt(4).toLowerCase() : '';
    legal = legal || this.legalMoves();
    for (var i = 0; i < legal.length; i++) {
      var m = legal[i];
      if (m.from === from && m.to === to && ((m.promotion || '') === promo || (!promo && !m.promotion))) return m;
    }
    return null;
  };

  Chess.prototype.moveToUci = function (m) {
    return sqName(m.from) + sqName(m.to) + (m.promotion || '');
  };

  /* ----------------------------------------------------------------------
     Evaluation
     ---------------------------------------------------------------------- */
  Chess.prototype.evaluate = function () {
    var b = this.board, i, p, t, white, idx, phase = 0;
    for (i = 0; i < 64; i++) {
      p = b[i];
      if (!p) continue;
      t = p.toLowerCase();
      if (t === 'q') phase += 4;
      else if (t === 'r') phase += 2;
      else if (t === 'b' || t === 'n') phase += 1;
    }
    var endgame = phase <= 6;
    var score = 0, wk = -1, bk = -1, wb = 0, bb = 0;
    var wPawns = [0, 0, 0, 0, 0, 0, 0, 0], bPawns = [0, 0, 0, 0, 0, 0, 0, 0];
    for (i = 0; i < 64; i++) {
      p = b[i];
      if (!p) continue;
      t = p.toLowerCase();
      white = p === p.toUpperCase();
      if (t === 'k') { if (white) wk = i; else bk = i; continue; }
      if (t === 'b') { if (white) wb++; else bb++; }
      idx = white ? i : mirror(i);
      if (t === 'p') { if (white) wPawns[i & 7]++; else bPawns[i & 7]++; }
      var val = PIECE_VALUE[t] + PST[t][idx];
      score += white ? val : -val;
    }
    if (wk >= 0) score += (endgame ? PST.ke[wk] : PST.k[wk]);
    if (bk >= 0) { var bki = mirror(bk); score -= (endgame ? PST.ke[bki] : PST.k[bki]); }
    if (wb >= 2) score += 28;
    if (bb >= 2) score -= 28;
    // Simple pawn-structure awareness: doubled and isolated pawns.
    for (var f = 0; f < 8; f++) {
      if (wPawns[f] > 1) score -= 12 * (wPawns[f] - 1);
      if (bPawns[f] > 1) score += 12 * (bPawns[f] - 1);
      var wNeigh = (f > 0 ? wPawns[f - 1] : 0) + (f < 7 ? wPawns[f + 1] : 0);
      var bNeigh = (f > 0 ? bPawns[f - 1] : 0) + (f < 7 ? bPawns[f + 1] : 0);
      if (wPawns[f] && !wNeigh) score -= 12;
      if (bPawns[f] && !bNeigh) score += 12;
    }
    score += this.turn === 'w' ? 10 : -10;
    return this.turn === 'w' ? score : -score;
  };

  /* ----------------------------------------------------------------------
     Search
     ---------------------------------------------------------------------- */
  function orderMoves(moves, first, history) {
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], s = 0;
      if (first && sameMove(m, first)) s = 1000000000;
      else if (m.captured) s = 1000000 + PIECE_VALUE[m.captured.toLowerCase()] * 10 - PIECE_VALUE[m.piece.toLowerCase()];
      else if (m.promotion) s = 900000 + PIECE_VALUE[m.promotion];
      else s = history[m.from * 64 + m.to] || 0;
      m._ord = s;
    }
    moves.sort(function (a, b) { return b._ord - a._ord; });
    return moves;
  }

  function Searcher(chess, deadline) {
    this.c = chess;
    this.deadline = deadline;
    this.nodes = 0;
    this.stopped = false;
    this.pv = [];
    this.history = new Int32Array(4096);
  }

  Searcher.prototype.checkTime = function () {
    if ((this.nodes & 511) === 0 && Date.now() > this.deadline) this.stopped = true;
    return this.stopped;
  };

  Searcher.prototype.qsearch = function (alpha, beta, ply) {
    this.nodes++;
    if (this.checkTime()) return 0;
    var c = this.c, us = c.turn;
    var stand = c.evaluate();
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (ply >= 28) return alpha;
    var inCheck = c.inCheck(us);
    var moves = c.pseudoMoves(!inCheck);
    if (!moves.length) return inCheck ? -MATE + ply : alpha;
    orderMoves(moves, null, this.history);
    var legalCount = 0;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      c.makeMove(m);
      if (c.inCheck(us)) { c.undoMove(); continue; }
      legalCount++;
      var score = -this.qsearch(-beta, -alpha, ply + 1);
      c.undoMove();
      if (this.stopped) return 0;
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }
    if (inCheck && !legalCount) return -MATE + ply;
    return alpha;
  };

  Searcher.prototype.negamax = function (depth, alpha, beta, ply) {
    this.nodes++;
    if (this.checkTime()) return 0;
    var c = this.c, us = c.turn;
    this.pv[ply] = [];
    var inCheck = c.inCheck(us);
    if (inCheck && depth < 8) depth++;
    if (depth <= 0) return this.qsearch(alpha, beta, ply);
    var moves = c.legalMoves();
    if (!moves.length) return inCheck ? -MATE + ply : 0;
    orderMoves(moves, null, this.history);
    var best = -INF, bestMove = null;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      c.makeMove(m);
      var score = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
      c.undoMove();
      if (this.stopped) return 0;
      if (score > best) { best = score; bestMove = m; }
      if (score > alpha) {
        alpha = score;
        this.pv[ply] = [m].concat(this.pv[ply + 1] || []);
      }
      if (alpha >= beta) {
        if (!m.captured && !m.promotion) this.history[m.from * 64 + m.to] += depth * depth;
        break;
      }
    }
    if (!bestMove) return alpha;
    return best;
  };

  Searcher.prototype.root = function (depth, first) {
    var c = this.c, us = c.turn;
    var moves = c.legalMoves();
    if (!moves.length) return null;
    orderMoves(moves, first, this.history);
    var alpha = -INF, beta = INF, best = null, bestScore = -INF;
    this.pv[0] = [];
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      c.makeMove(m);
      var score = -this.negamax(depth - 1, -beta, -alpha, 1);
      c.undoMove();
      if (this.stopped) return null;
      if (score > bestScore) {
        bestScore = score; best = m;
        this.pv[0] = [m].concat(this.pv[1] || []);
      }
      if (score > alpha) alpha = score;
    }
    if (!best) return null;
    return { move: best, score: bestScore, pv: this.pv[0].slice() };
  };

  /* Search a FEN. Returns evaluation from the side-to-move's point of view
     (cp/mate) plus White-relative copies, the best line, and game-over info. */
  function search(fen, options) {
    options = options || {};
    var movetime = Math.max(30, Number(options.movetime) || 500);
    var maxDepth = Math.max(1, Number(options.depth) || 64);
    var started = Date.now();
    var c = new Chess(fen);
    var legal = c.legalMoves();
    var side = c.turn;
    var base = { fen: c.fen(), sideToMove: side, nodes: 0, depth: 0, timeMs: 0 };

    if (!legal.length) {
      var check = c.inCheck(side);
      base.bestUci = ''; base.bestSan = ''; base.pvUci = []; base.pvSan = [];
      base.cp = null; base.mate = null;
      base.cpWhite = check ? (side === 'w' ? -10000 : 10000) : 0;
      base.mateWhite = check ? (side === 'w' ? -1 : 1) : null;
      base.gameOver = { checkmate: check, stalemate: !check, winner: check ? other(side) : null };
      base.timeMs = Date.now() - started;
      return base;
    }

    var deadline = started + movetime;
    var s = new Searcher(c, deadline);
    var best = null, reached = 0, unfinished = 0;
    for (var d = 1; d <= maxDepth; d++) {
      if (d > 1 && Date.now() >= deadline) break;
      var res = s.root(d, best ? best.move : null);
      if (s.stopped || !res) { unfinished = d; break; }
      best = res; reached = d;
      if (Math.abs(best.score) >= MATE - 200) break;
    }
    if (!best) {
      // Extremely short time budget: make sure at least a legal move is returned.
      s = new Searcher(c, Date.now() + 400);
      best = s.root(1, null) || { move: legal[0], score: 0, pv: [legal[0]] };
      reached = 1;
    }

    var score = best.score, cp = null, mate = null;
    if (score >= MATE - 500) {
      var plies = MATE - score;
      mate = Math.max(1, Math.ceil(plies / 2));
    } else if (score <= -MATE + 500) {
      var plies2 = MATE + score;
      mate = -Math.max(1, Math.ceil(plies2 / 2));
    } else {
      cp = Math.round(score);
    }
    var bestSan = c.san(best.move, legal);
    var pvUci = [], pvSan = [];
    var played = 0;
    for (var p = 0; p < best.pv.length; p++) {
      var pm = best.pv[p];
      var curLegal = c.legalMoves();
      var found = null;
      for (var q = 0; q < curLegal.length; q++) if (sameMove(curLegal[q], pm)) { found = curLegal[q]; break; }
      if (!found) break;
      pvUci.push(c.moveToUci(found));
      pvSan.push(c.san(found, curLegal));
      c.makeMove(found); played++;
    }
    for (var u = 0; u < played; u++) c.undoMove();

    return {
      fen: base.fen, sideToMove: side,
      cp: cp, mate: mate,
      cpWhite: cp == null ? (mate > 0 === (side === 'w') ? 10000 : -10000) : (side === 'w' ? cp : -cp),
      mateWhite: mate == null ? null : (side === 'w' ? mate : -mate),
      bestUci: c.moveToUci(best.move), bestSan: bestSan,
      pvUci: pvUci, pvSan: pvSan,
      depth: reached, nodes: s.nodes, timeMs: Date.now() - started,
      unfinishedDepth: unfinished,
      gameOver: null
    };
  }

  /* ----------------------------------------------------------------------
     Small helpers shared by the UI and worker
     ---------------------------------------------------------------------- */
  function parsePgnMoves(pgn) {
    var tokens = String(pgn || '').replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
    var out = [];
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (!t) continue;
      t = t.replace(/^\d+\.(\.\.)?/, '');
      if (!t || /^\d+\.+$/.test(t)) continue;
      if (t === '1-0' || t === '0-1' || t === '1/2-1/2' || t === '*') continue;
      if (/^[a-hKQRNBOo0-9x=+#!?-]+$/.test(t)) out.push(t);
    }
    return out;
  }

  function lineToUci(startFen, sanMoves) {
    var c = new Chess(startFen || START_FEN);
    var uci = [], sans = [], fens = [c.fen()];
    for (var i = 0; i < sanMoves.length; i++) {
      var map = c.sanMap();
      var m = map[normalizeSan(sanMoves[i])];
      if (!m) return null;
      uci.push(c.moveToUci(m));
      sans.push(c.san(m));
      c.makeMove(m);
      fens.push(c.fen());
    }
    return { uci: uci, sans: sans, fens: fens, finalFen: c.fen(), chess: c };
  }

  global.CHOP_ENGINE = {
    START_FEN: START_FEN,
    MATE: MATE,
    Chess: Chess,
    search: search,
    sqName: sqName,
    sqIndex: sqIndex,
    parsePgnMoves: parsePgnMoves,
    lineToUci: lineToUci,
    normalizeSan: normalizeSan,
    sameMove: sameMove
  };
})(typeof self !== 'undefined' ? self : this);
