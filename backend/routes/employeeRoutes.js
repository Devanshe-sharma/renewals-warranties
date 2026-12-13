const express = require('express');
const router = express.Router();
const Employee = require('../models/Employee');
const { getHrDirectory } = require('../utils/hrEmployees');

// Employee list for the renewal forms (new / update / edit), alphabetical by
// name. Comes from the HR-Forms directory so it matches every other list in
// the app; it's returned in the field names the renewal forms were built
// on (Emp_name, desig Email Id, ...). _id is the HR employee ID.
//
// If HR-Forms can't be reached, falls back to the old hand-imported
// `employees` collection (also alphabetical) so the forms still work.
const toRenewalShape = (e) => ({
  _id: e.empId || e.email,
  Emp_id: e.empId,
  Emp_name: e.name,
  Department: e.dept,
  Designation: e.designation,
  'desig Email Id': e.email,
  'Reporting Manager': e.reportingHead,
});

router.get('/', async (req, res) => {
  try {
    const directory = await getHrDirectory();
    return res.json(directory.map(toRenewalShape));
  } catch (err) {
    console.error('HR employee directory unavailable, using local list:', err.message);
  }
  try {
    const data = await Employee.find({ Emp_name: { $nin: ['', null] } }).lean();
    data.sort((a, b) => String(a.Emp_name).trim().localeCompare(String(b.Emp_name).trim(), 'en', { sensitivity: 'base' }));
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Default renewer (head of Admin) for a new renewal — department-head data
// only lives in the local role list, not in HR-Forms's employee API.
router.get('/admin-head', async (req, res) => {
  try {
    const admin = await Employee.findOne({
      Department: { $regex: /admin/i },
      $or: [{ 'Department Head': { $nin: ['', null] } }, { 'Dept Head Email': { $nin: ['', null] } }],
    }).lean();
    res.json({
      name: admin?.['Department Head'] || admin?.Emp_name || '',
      department: 'Admin',
      email: admin?.['Dept Head Email'] || admin?.['desig Email Id'] || '',
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
