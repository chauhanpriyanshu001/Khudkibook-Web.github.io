(() => {
  const branchSelect = document.getElementById('branch');
  const semesterSelect = document.getElementById('semester');
  const submit = document.getElementById('submit');
  const status = document.getElementById('directory-status');
  const dataElement = document.getElementById('kb-diploma-directory-data');
  if (!branchSelect || !semesterSelect || !submit || !dataElement) return;

  let branches = [];
  try {
    branches = JSON.parse(dataElement.textContent || '[]');
  } catch (_) {
    if (status) status.textContent = 'The Diploma directory could not be loaded. Please return to the home page.';
    return;
  }

  const branchById = new Map(branches.map(branch => [branch.id, branch]));

  function updateSemesterOptions() {
    const branch = branchById.get(branchSelect.value);
    semesterSelect.replaceChildren(new Option('Choose a semester', ''));
    for (const semester of branch?.semesters || []) {
      semesterSelect.add(new Option(semester.label, String(semester.number)));
    }
    semesterSelect.disabled = !branch || !branch.semesters.length;
    if (status) {
      status.textContent = branch
        ? `Choose an available semester for ${branch.name}.`
        : 'Choose a Diploma branch and semester to open its subject directory.';
    }
  }

  branchSelect.addEventListener('change', updateSemesterOptions);
  semesterSelect.addEventListener('change', () => {
    if (!status) return;
    const branch = branchById.get(branchSelect.value);
    const semester = branch?.semesters.find(item => String(item.number) === semesterSelect.value);
    status.textContent = semester ? `${branch.name} · ${semester.label}` : 'Choose an available semester.';
  });

  submit.addEventListener('click', event => {
    event.preventDefault();
    const branch = branchById.get(branchSelect.value);
    const semester = branch?.semesters.find(item => String(item.number) === semesterSelect.value);
    if (!semester) {
      if (status) status.textContent = 'Choose a branch and an available semester first.';
      return;
    }
    window.location.assign(semester.route);
  });
})();
