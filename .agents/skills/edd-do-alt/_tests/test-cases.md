# EDD-Plan Test Cases

# Common Cases
## Pre-conditions
Given an Existing Skill

## Plan for Add Tests
Given a PLAN to Add Test for an uncovered test-case
WHEN implementing an EDD plan
THEN add A test for THAT uncovered test-case to existing suite.

### Deterministic Tests
Given a PLAN to Add Test for an uncovered test-case
AND the test-case describes a result-schema or shape type of check
WHEN implementing an EDD plan
THEN ADD a Deterministic Test
AND that test checks the agent's output against the expected schema
AND that test checks output against a schema stored as refernece wtihin the tested skill.

Given a PLAN to Add Test for an uncovered test-case
AND the test-case describes a result-value type of check
WHEN implementing an EDD plan
THEN ADD a Deterministic Test
AND that test compares the agent's output value against the expected value.

Given a PLAN to Add Test for an uncovered test-case
AND the test-case describes a result-direction or pattern type of check
WHEN implementing an EDD plan
THEN ADD a Deterministic Test
AND that test checks the agent's output contains the expected pattern.

### Judge Tests
Given a PLAN to Add Test for an uncovered test-case
AND the test-case describes a quality or characteristic type of check
WHEN implementing an EDD plan
THEN ADD a judgement test
AND that test uses a rubric that described the desirable version of the output quality or characteristic. 

## Plan for Modify Skill
Given A PLan to MODIFY the Skill 
AND the Plan addresses a failing deterministic test
WHen implementing an EDD plan
THEN ONLY the SKILL file, or reference files, are modified to fix the failing test
AND the modification does NOT repeat the test logic
AND the modification focuses on improving specfically what the Test case Covers.

Given A PLan to MODIFY the Skill 
AND the Plan addresses a failing judgement test
WHen implementing an EDD plan
THEN ONLY the SKILL file, or reference files, are modified to fix the failing test
AND the modification does NOT repeat the test rubric
AND the modification focuses on improving the skill's ability to produce outputs that would pass the rubric. 

## Plan for Modify Tests
Given A PLan to MODIFY the TESTS 
AND the Plan addresses a failing judgement test
AND the PLan calls for modifying the test-fixture so that it aligns with the expected conditions
WHen implementing an EDD plan
Then ONLY the test-fixtures are changed ( such as the test prompt harness, or the test input data)
AND the change aligns the fixture with the expected conditions.


Given A PLan to MODIFY the TESTS 
AND the Plan addresses a failing judgement test
AND the PLan calls for modifying the test-rubric so that it aligns with the user expectations
WHen implementing an EDD plan
Then ONLY the test-rubric is changed
AND the change aligns the rubric with the quality expectations.

GIVEN a PLAN to add a test that checks Output Schema
WHen implementing an EDD plan
THEN add Tests to check output schema against the expected structure, stored along side the skill. 

## Plan for NO-Change
Given a PLAN that calls for NO-CHANGE
WHEN implementing an EDD plan
THEN NO CHANGES are made, and the skill exits citing the PLAN as the reason.

# Edge Cases

### PLan for No Test-Suite
Given a PLAN to ADD a Test-suite
AND NO test-suite exists
WHEN implementing an EDD plan
THEN create a test-suite along side the skill
AND crate 1 test to cover 1 uncovered test-case from the skill's test-cases
AND the test should be added to the test-suite
AND the test follows the expectations for adding a Test.


Given a PLAN to ADD a Test-suite
AND test-suite ALREADY exists
WHEN implementing an EDD plan
THEN NO CHANGES ARE MADE
AND the Skill exits citing the disparity between the Plan and the existing TEST SUITE.

# Universal Expectations
Given any scenario
WHEN implementing an EDD plan
THEN create a sentinel document that includes:
- the files impacted by the change, if any
- and the path to the plan file that initiated the change

Given any PLan to Add Test, Improve Skill, or Modify Tests
WHEN implementing an EDD plan
THEN the impacted files should ONLY be within the Skill's directory
AND the impacted files should be listed in the sentinel document
AND the impacted files should conform to the pattern appropriate to the type of change planned.
- Add Test -> new tests and test fixtures or modified test files.
- Improve Skill -> modified skill files
- Modify Tests -> modified test files or modified test fixture files.

