# EDD-Plan Test Cases

# Common Cases
## Pre-conditions
Given an Existing Skill with test-cases
AND the skill have a test-suite

## Plan for Add Tests
Given ALL tests are passing
AND NOT all test-cases are covered
WHEN planning an EDD interation
THEN plan to add A test for ONE uncovered test-case.

## Deterministic Tests go First
Given an Existing Skill with test-cases
AND an existing test-suite
AND ALL tests are passing
AND NOT all test-cases are covered
AND some uncovered deterministic test-cases
AND some uncovered judge test-cases
WHEN planning an EDD interation
THEN plan to add A test for ONE uncovered DETERMINISTIC test-case.

## Judge Tests go Second
Given an Existing Skill with test-cases
AND an existing test-suite
AND ALL tests are passing
AND NOT all test-cases are covered
AND ALL deterministic test-cases are covered
AND some uncovered judge test-cases remain
WHEN planning an EDD interation
THEN plan to add A test for ONE uncovered JUDGE test-case.

## Plan for Modify Skill
Given some deterministic tests are failing
AND those tests are failing due to poor Agentic Output
WHen planning an EDD iteraction
THEN plan to modify the skill to fix the failing tests

Given some judge tests are failing
AND those tests are failing due to poor Agentic Output
WHen planning an EDD iteraction
THEN plan to modify the skill to improve the output quality
AND the skill modification does NOT repeat the judge test logic.

## Plan for Modify Tests
Given some tests are failing
AND those tests are failing due to Interretation Failures
WHEn planning an EDD iteraction
Then plan to modify one test-fixture ( such as the test prompt harness, or the test input data) to align with the expected conditions.

Given some tests are failing
AND those tests are failing due to llm-judge mis-behaviors
WHEn planning an EDD iteraction
Then plan to modify 1 Test to align quality expectations with the expected conditions.

GIVEN NO existing tests that check Output Schema
WHEN planning an EDD iteration
THEN plan to add a test that checks the output schema

Given ALL Tests are passing
AND All test are permissive checks
WHEN planning an EDD iteration
THEN plan to add a test that check output in Detail

Given ALL Tests are passing
AND All tests are mix of permissive, and detailed deterministic checks
WHEN planning an EDD iteration
THEN plan to add a test that judges output quality based on the criteria defined in the test-cases.

## Plan for NO-Change
Given ALL tests are passing
AND all test-cases are covered
WHEN planning an EDD iteraction
THEN plan for NO-CHANGE

# Edge Cases

### No Test-Suite
Given an Existing Skill with test-cases
AND NO test-suite
WHEN Planning an EDD iteration
THEN plan to create a test-suite
AND plan to add 1 test to cover 1 uncovered test-case.

### No Test Cases

Given an Existing Skill 
AND NO test-cases
WHEN Planning an EDD iteration
THEN plan NO-CHANGE
AND Report there are no test-cases to user.

### All Tests Failing
Given an Existing Skill with test-cases
AND an existing test-suite
AND ALL tests are failing
WHEN Planning an EDD iteration
THEN plan NO-CHANGE
AND Report all tests are failing to user.


# Universal Expectations
Given any scenario
WHEN planning an EDD iteration
THEN create a plan document that includes:
- Change Decision (Add Test, Improve Skill, Modify Tests, or No Change)
- Description (Brief Written explanation of the change to be made)

Given any scenario that results in (Add Test, Improve Skill, or Modify Tests)
WHEN planning an EDD iteration
THEN create a plan document that includes a Hypothesized Impact section
AND the Hypothesized Impact section should include:
    - Either a written explanation, or a list of test-case IDs that would be impacted

