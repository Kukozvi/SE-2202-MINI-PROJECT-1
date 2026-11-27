// Seasons in calendar order; used to turn a semester into a sortable number.
const SEMESTER_ORDER = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 };
// The only semester format the assignment guarantees, e.g. "Fall 2025".
const SEMESTER_PATTERN = /^(Winter|Spring|Summer|Fall) (\d{4})$/;
// Shown whenever a field is missing, so missing data looks the same everywhere.
const TEXT_PLACEHOLDER = "Unknown";
const NUMBER_PLACEHOLDER = "N/A";

class Course {
  // Private fields: the rest of the code can only read them through the getters below.
  #id;
  #title;
  #department;
  #level;
  #credits;
  #instructor;
  #semester;
  #description;

  // Throws if the entry is unusable so the loader can skip it instead of crashing.
  // Other missing fields are replaced with placeholders instead of throwing.
  constructor(data) {
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Course entry is not an object.");
    }
    const id = Course.cleanText(data.id);
    const title = Course.cleanText(data.title);
    if (id === TEXT_PLACEHOLDER && title === TEXT_PLACEHOLDER) {
      throw new Error("Course entry has neither an id nor a title.");
    }
    this.#id = id;
    this.#title = title;
    this.#department = Course.cleanText(data.department);
    this.#level = Course.cleanNumber(data.level);
    this.#credits = Course.cleanNumber(data.credits);
    this.#instructor = Course.cleanText(data.instructor);
    this.#semester = Course.cleanText(data.semester);
    this.#description = Course.cleanText(data.description, "No description available.");
  }

  // Treats null, undefined, non-strings and blank strings as missing.
  static cleanText(value, fallback = TEXT_PLACEHOLDER) {
    if (typeof value !== "string" || value.trim() === "") {
      return fallback;
    }
    return value.trim();
  }

  // Anything that is not a real number (null, text, NaN, Infinity) is treated as missing.
  static cleanNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  get id() { return this.#id; }
  get title() { return this.#title; }
  get department() { return this.#department; }
  get level() { return this.#level; }
  get credits() { return this.#credits; }
  get instructor() { return this.#instructor; }
  get semester() { return this.#semester; }
  get description() { return this.#description; }

  /**
   * Number that orders semesters chronologically, or null if the semester is invalid.
   * Year * 4 + season index, so Fall 2025 (8103) < Winter 2026 (8104).
   */
  get semesterValue() {
    const match = SEMESTER_PATTERN.exec(this.#semester);
    if (match === null) {
      return null;
    }
    return Number(match[2]) * 4 + SEMESTER_ORDER[match[1]];
  }

  /**
   * Value of a filterable property as a string (or null if the value is missing).
   * Dropdown values are always strings, so numbers are converted to match them.
   */
  getFilterValue(key) {
    const value = this[key];
    return value === null ? null : String(value);
  }

  /** Label/value pairs shown in the details panel. */
  getDetailFields() {
    return [
      ["Title", this.#title],
      ["Department", this.#department],
      ["Level", this.#level ?? NUMBER_PLACEHOLDER],
      ["Credits", this.#credits ?? NUMBER_PLACEHOLDER],
      ["Instructor", this.#instructor],
      ["Semester", this.#semester],
    ];
  }
}

// Each key must match a Course getter name and the id of its dropdown
// ("department" -> #filterDepartment, see getFilterSelect).
const FILTER_KEYS = ["department", "level", "credits", "instructor"];
// These sort numerically in the dropdown (so 100 comes before 200, not "100" vs "20").
const NUMERIC_FILTER_KEYS = ["level", "credits"];

const fileInput = document.getElementById("fileInput");
const messageBox = document.getElementById("message");
const sortSelect = document.getElementById("sortSelect");
const courseListElement = document.getElementById("courseList");
const courseDetailsElement = document.getElementById("courseDetails");

let allCourses = [];
let selectedCourse = null;

function getFilterSelect(key) {
  return document.getElementById("filter" + key[0].toUpperCase() + key.slice(1));
}

// type is a CSS class ("error" or "warning") that sets the message colour.
function showMessage(text, type) {
  messageBox.textContent = text;
  messageBox.className = type;
}

function clearMessage() {
  showMessage("", "");
}

/** Converts the raw file text into Course objects; throws an Error with a user-friendly message. */
function parseCourses(text) {
  if (text.trim() === "") {
    throw new Error("The file is empty.");
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    // Replace the technical parser message with one a user can understand.
    throw new Error("Invalid JSON file format.");
  }
  if (!Array.isArray(data)) {
    throw new Error("The JSON file must contain a list of courses.");
  }

  // One bad entry should not stop the rest from loading, so skip and count it.
  const courses = [];
  let skippedCount = 0;
  for (const entry of data) {
    try {
      courses.push(new Course(entry));
    } catch {
      skippedCount++;
    }
  }
  if (courses.length === 0) {
    throw new Error("No valid courses were found in the file.");
  }
  return { courses, skippedCount };
}

// On failure, any previously loaded courses are cleared so stale data is not shown.
function handleFileText(text) {
  try {
    const { courses, skippedCount } = parseCourses(text);
    allCourses = courses;
    selectedCourse = null;
    populateFilters();
    resetControls();
    renderCourseDetails();
    renderCourseList();
    if (skippedCount > 0) {
      showMessage(`Loaded ${courses.length} courses. Skipped ${skippedCount} invalid entries.`, "warning");
    } else {
      clearMessage();
    }
  } catch (error) {
    clearCourses();
    showMessage(error.message, "error");
  }
}

function clearCourses() {
  allCourses = [];
  selectedCourse = null;
  populateFilters();
  renderCourseDetails();
  renderCourseList();
}

function handleFileSelected() {
  const file = fileInput.files[0];
  // Happens if the user opens the file picker and cancels.
  if (!file) {
    return;
  }
  const reader = new FileReader();
  // Reading is asynchronous: the text is only available inside onload.
  reader.onload = () => handleFileText(reader.result);
  reader.onerror = () => {
    clearCourses();
    showMessage("The file could not be read.", "error");
  };
  reader.readAsText(file);
}

/** Unique, sorted values for one filter, ignoring missing values. */
function getUniqueValues(key) {
  const values = allCourses
    .map((course) => course.getFilterValue(key))
    .filter((value) => value !== null);
  // A Set keeps only one copy of each value.
  const uniqueValues = [...new Set(values)];
  if (NUMERIC_FILTER_KEYS.includes(key)) {
    // Values are strings by now, so convert back to numbers for comparison.
    return uniqueValues.sort((a, b) => Number(a) - Number(b));
  }
  return uniqueValues.sort((a, b) => a.localeCompare(b));
}

function populateFilters() {
  for (const key of FILTER_KEYS) {
    const select = getFilterSelect(key);
    // replaceChildren clears old options first so loading a second file does not duplicate them.
    // It also resets every filter back to "All".
    select.replaceChildren(new Option("All", ""));
    for (const value of getUniqueValues(key)) {
      select.add(new Option(value, value));
    }
  }
}

// Filters are already reset by populateFilters; only the sort needs resetting.
function resetControls() {
  sortSelect.value = "none";
}

function getActiveFilters() {
  return FILTER_KEYS
    .map((key) => ({ key, value: getFilterSelect(key).value }))
    .filter((filter) => filter.value !== "");
}

function applyFilters(courses) {
  const activeFilters = getActiveFilters();
  // A course stays only if it matches every active filter; with none active, all courses stay.
  return courses.filter((course) =>
    activeFilters.every((filter) => course.getFilterValue(filter.key) === filter.value)
  );
}

/** Missing/invalid semesters always go to the end, whichever direction is chosen. */
function compareSemesters(courseA, courseB, direction) {
  const valueA = courseA.semesterValue;
  const valueB = courseB.semesterValue;
  if (valueA === null && valueB === null) {
    return 0;
  }
  if (valueA === null) {
    return 1;
  }
  if (valueB === null) {
    return -1;
  }
  return (valueA - valueB) * direction;
}

// direction is 1 for ascending and -1 for descending.
// numeric: true makes "CS20" sort before "CS100" instead of after it.
function compareText(textA, textB, direction) {
  return textA.localeCompare(textB, undefined, { numeric: true }) * direction;
}

// Keys match the option values of the sort dropdown in index.html.
const SORT_FUNCTIONS = {
  "id-asc": (a, b) => compareText(a.id, b.id, 1),
  "id-desc": (a, b) => compareText(a.id, b.id, -1),
  "title-asc": (a, b) => compareText(a.title, b.title, 1),
  "title-desc": (a, b) => compareText(a.title, b.title, -1),
  "semester-asc": (a, b) => compareSemesters(a, b, 1),
  "semester-desc": (a, b) => compareSemesters(a, b, -1),
};

function applySort(courses) {
  const sortFunction = SORT_FUNCTIONS[sortSelect.value];
  // "None" has no entry, so the original file order is kept.
  if (!sortFunction) {
    return courses;
  }
  // sort() changes the array it is called on, so sort a copy to keep allCourses in file order.
  return [...courses].sort(sortFunction);
}

function renderCourseList() {
  courseListElement.replaceChildren();
  const visibleCourses = applySort(applyFilters(allCourses));

  if (visibleCourses.length === 0) {
    const emptyMessage = document.createElement("p");
    emptyMessage.textContent = allCourses.length === 0
      ? "No courses loaded."
      : "No courses match the selected filters.";
    courseListElement.append(emptyMessage);
    return;
  }

  for (const course of visibleCourses) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "course-item";
    item.textContent = course.id;
    // Compares object identity, so duplicate courses are not both highlighted.
    if (course === selectedCourse) {
      item.classList.add("selected");
    }
    item.addEventListener("click", () => selectCourse(course));
    courseListElement.append(item);
  }
}

// Re-renders the list as well so the highlight moves to the clicked course.
function selectCourse(course) {
  selectedCourse = course;
  renderCourseDetails();
  renderCourseList();
}

function renderCourseDetails() {
  courseDetailsElement.replaceChildren();
  if (selectedCourse === null) {
    const prompt = document.createElement("p");
    prompt.textContent = "Select a course to see its details.";
    courseDetailsElement.append(prompt);
    return;
  }

  const heading = document.createElement("h3");
  heading.textContent = selectedCourse.id;
  courseDetailsElement.append(heading);

  // textContent (not innerHTML) so any HTML inside the JSON file is shown as plain text, not run.
  for (const [label, value] of selectedCourse.getDetailFields()) {
    const line = document.createElement("p");
    const labelElement = document.createElement("strong");
    labelElement.textContent = `${label}: `;
    // String() because level and credits are numbers.
    line.append(labelElement, String(value));
    courseDetailsElement.append(line);
  }

  const description = document.createElement("p");
  description.textContent = selectedCourse.description;
  courseDetailsElement.append(description);
}

fileInput.addEventListener("change", handleFileSelected);
sortSelect.addEventListener("change", renderCourseList);
for (const key of FILTER_KEYS) {
  getFilterSelect(key).addEventListener("change", renderCourseList);
}
