def test_ex380_prep_is_linked_and_served(client):
    home = client.get("/")
    assert home.status_code == 200
    assert 'href="./ex380/"' in home.text
    assert "RHCSA" in home.text

    prep = client.get("/ex380/")
    assert prep.status_code == 200
    assert "Hands-on test prep" in prep.text
    assert "The app does not connect to or grade your cluster." in prep.text

    for asset in ("lab.css", "lab.js", "labs.js"):
        assert client.get(f"/ex380/{asset}").status_code == 200
