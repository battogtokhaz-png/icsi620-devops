// semgrep --test rules/  ->  ruleid: илрэх ёстой, ok: илрэх ёсгүй.

// Анхны server.js: эзэмшил шалгахгүйгээр шууд цуцална.
function original(req, res, cancel) {
  // ruleid: cancel-without-ownership-check
  if (req.method === 'POST' && cancel) return send(200, booking.cancel(cancel[1]));
}

// Шалгалт cancel-ийн ДАРАА байвал хамгаалалт болохгүй.
function checkTooLate(user, r) {
  // ruleid: cancel-without-ownership-check
  booking.cancel(r.id);
  if (!authorize(user, 'reservation:cancel', r)) { return 403; }
}

// Манай засвар: deny by default, төвлөрсөн authorize().
function fixed(user, id) {
  const r = findReservation(id);
  if (!r) { return send(404, {}); }
  if (!authorize(user, 'reservation:cancel', r)) { return send(403, {}); }
  // ok: cancel-without-ownership-check
  return send(200, booking.cancel(r.id));
}

// Лекцийн жишээ: эзэмшлийг шууд харьцуулах.
function lectureStyle(req, res) {
  const r = findReservation(req.params.id);
  if (!r) { return res.status(404).end(); }
  if (r.userId !== req.user.id && req.user.role !== 'admin') { return res.status(403).end(); }
  // ok: cancel-without-ownership-check
  booking.cancel(r.id);
}
